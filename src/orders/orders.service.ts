import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateOrderDto } from './dto/create-order.dto';
import { PrismaService } from 'src/prisma/prisma.service';
import { OrderPaginationDto } from './dto/order-paginations.dto';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { ChangeOrderStatusDto } from './dto/change-order-status.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { NATS_SERVICE } from 'src/config/service';
import { firstValueFrom } from 'rxjs';
import { OrderWithProducts } from './enum/interfaces/order-with-products.interface';
import { PaidOrderDto } from './dto/paid-order-dto';
import { PaymentSession } from './enum/interfaces/payment-session.interface';

interface Movie {
  id: number;
  title: string;
  rentalPrice: number;
  posterUrl?: string;
  genre?: string;
}

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    @Inject(NATS_SERVICE) private readonly client: ClientProxy,
  ) {}

  async create(createOrderDto: CreateOrderDto): Promise<OrderWithProducts> {
    try {
      const normalizedItems =
        createOrderDto.items && createOrderDto.items.length > 0
          ? createOrderDto.items.map((item) => ({
              movieId: Number(item.movieId ?? item.productId),
              rentalDays: Number(
                item.rentalDays ?? createOrderDto.rentalDays ?? 1,
              ),
              quantity: Number(item.quantity ?? 1),
            }))
          : createOrderDto.movieId
            ? [
                {
                  movieId: Number(createOrderDto.movieId),
                  rentalDays: Number(createOrderDto.rentalDays ?? 1),
                  quantity: 1,
                },
              ]
            : [];

      if (
        normalizedItems.length === 0 ||
        normalizedItems.some((item) => !item.movieId || Number.isNaN(item.movieId))
      ) {
        throw new RpcException({
          status: HttpStatus.BAD_REQUEST,
          message: 'At least one valid movieId is required to create a rental',
        });
      }

      const movieIds = normalizedItems.map((item) => item.movieId);
      const movies = await firstValueFrom(
        this.client.send<Movie[]>({ cmd: 'validateMovies' }, movieIds),
      );

      const moviesById = new Map(
        movies.map((movie) => [movie.id, movie] as const),
      );

      const getMovie = (movieId: number): Movie => {
        const movie = moviesById.get(movieId);
        if (!movie) {
          throw new RpcException({
            status: HttpStatus.BAD_REQUEST,
            message: `Movie ${movieId} not found`,
          });
        }
        return movie;
      };

      const rentalDate = new Date();
      const firstItem = normalizedItems[0];
      const primaryMovie = getMovie(firstItem.movieId);
      const maxRentalDays = Math.max(
        ...normalizedItems.map((item) => item.rentalDays),
      );
      const primaryReturnDate = new Date(
        rentalDate.getTime() + maxRentalDays * 24 * 60 * 60 * 1000,
      );

      const totalAmount = Number(
        normalizedItems
          .reduce(
            (acc, item) =>
              acc +
              getMovie(item.movieId).rentalPrice *
                item.rentalDays *
                item.quantity,
            0,
          )
          .toFixed(2),
      );

      const totalItems = normalizedItems.reduce(
        (acc, item) => acc + item.quantity,
        0,
      );

      const order = await this.prisma.order.create({
        data: {
          totalAmount,
          totalItems,
          userId: createOrderDto.userId ?? null,
          userEmail: createOrderDto.userEmail ?? null,
          userName: createOrderDto.userName ?? null,
          movieId: String(primaryMovie.id),
          movieTitle:
            normalizedItems.length === 1
              ? primaryMovie.title
              : normalizedItems
                  .map((i) => getMovie(i.movieId).title)
                  .join(', '),
          rentalDays: maxRentalDays,
          rentalDate,
          returnDate: primaryReturnDate,
          orderItems: {
            createMany: {
              data: normalizedItems.map((item) => {
                const movie = getMovie(item.movieId);
                return {
                  productId: movie.id,
                  movieId: String(movie.id),
                  movieTitle: movie.title,
                  rentalDays: item.rentalDays,
                  rentalDate,
                  returnDate: new Date(
                    rentalDate.getTime() +
                      item.rentalDays * 24 * 60 * 60 * 1000,
                  ),
                  quantity: item.quantity,
                  price: movie.rentalPrice,
                };
              }),
            },
          },
        },
        include: {
          orderItems: {
            select: {
              price: true,
              quantity: true,
              productId: true,
              movieId: true,
              movieTitle: true,
              rentalDays: true,
              rentalDate: true,
              returnDate: true,
            },
          },
        },
      });

      if (order.userEmail) {
        this.client.emit('mail.rental.created', {
          email: order.userEmail,
          userName: order.userName ?? 'Cliente',
          orderId: order.id,
          movieTitle: order.movieTitle ?? primaryMovie.title,
          rentalDays: order.rentalDays,
          rentalDate: order.rentalDate,
          returnDate: order.returnDate,
          totalAmount: order.totalAmount,
        });
      }

      return {
        ...order,
        orderItems: order.orderItems.map((orderItem) => ({
          ...orderItem,
          name:
            orderItem.movieTitle ??
            getMovie(orderItem.productId).title,
        })),
      };
    } catch (error) {
      if (error instanceof RpcException) {
        throw error;
      }
      if (typeof error === 'object' && error !== null) {
        throw new RpcException(error);
      }
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Check logs',
      });
    }
  }

  async findAll(orderPaginationDto: OrderPaginationDto) {
    const { page = 1, limit = 10, status, userId } = orderPaginationDto;
    const where = {
      ...(status ? { status } : {}),
      ...(userId ? { userId } : {}),
    };

    const totalOrders = await this.prisma.order.count({ where });
    const lastPage = Math.max(1, Math.ceil(totalOrders / limit));

    return {
      data: await this.prisma.order.findMany({
        skip: (page - 1) * limit,
        take: limit,
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          orderItems: true,
          orderReceipts: true,
        },
      }),
      meta: {
        total: totalOrders,
        page,
        lastPage,
      },
    };
  }

  async findUserHistory(userId: string) {
    const rentals = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { rentalDate: 'desc' },
      include: {
        orderItems: true,
        orderReceipts: true,
      },
    });

    const summary = {
      total: rentals.length,
      paid: rentals.filter((r) => r.status === 'PAID').length,
      pending: rentals.filter((r) => r.status === 'PENDING').length,
      cancelled: rentals.filter((r) => r.status === 'CANCELLED').length,
    };

    return {
      data: rentals,
      summary,
    };
  }

  async findOne(id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id },
      include: {
        orderItems: true,
        orderReceipts: true,
      },
    });
    if (!order) {
      throw new RpcException({
        status: HttpStatus.NOT_FOUND,
        message: `Order with id ${id} not found`,
      });
    }
    return order;
  }

  async cancelOrder(cancelOrderDto: CancelOrderDto) {
    const { id, userId } = cancelOrderDto;
    const order = await this.findOne(id);

    if (userId && order.userId && order.userId !== userId) {
      throw new RpcException({
        status: HttpStatus.FORBIDDEN,
        message: 'You are not allowed to cancel this rental',
      });
    }

    if (order.status === 'CANCELLED') {
      return order;
    }

    if (order.status === 'DELIVERED') {
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Completed rentals cannot be cancelled',
      });
    }

    const updated = await this.prisma.order.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: {
        orderItems: true,
        orderReceipts: true,
      },
    });

    this.client.emit('payment.cancelled', { orderId: id });
    if (updated.userEmail) {
      this.client.emit('mail.rental.cancelled', {
        email: updated.userEmail,
        userName: updated.userName ?? 'Cliente',
        orderId: updated.id,
        movieTitle: updated.movieTitle ?? 'Película',
      });
    }

    return updated;
  }

  async changeOrderStatus(changeOrderStatusDto: ChangeOrderStatusDto) {
    const { id, status } = changeOrderStatusDto;
    const order = await this.findOne(id);
    if (order.status === status) {
      return order;
    }
    return this.prisma.order.update({
      where: { id },
      data: { status },
      include: {
        orderItems: true,
        orderReceipts: true,
      },
    });
  }

  async createPaymentSession(
    order: OrderWithProducts,
  ): Promise<PaymentSession> {
    const paymentSession = await firstValueFrom(
      this.client.send<PaymentSession>('create.payment.session', {
        orderId: order.id,
        userId: order.userId ?? undefined,
        userEmail: order.userEmail ?? undefined,
        userName: order.userName ?? undefined,
        movieTitle: order.movieTitle ?? undefined,
        currency: 'mxn',
        items: order.orderItems.map((item) => ({
          name: `${item.movieTitle ?? item.name} (${item.rentalDays} días)`,
          price: Number((item.price * item.rentalDays).toFixed(2)),
          quantity: item.quantity,
        })),
      }),
    );

    return paymentSession;
  }

  async paidOrder(paidOrderDto: PaidOrderDto) {
    const existing = await this.prisma.order.findUnique({
      where: { id: paidOrderDto.orderId },
      include: { orderReceipts: true },
    });

    if (!existing) {
      throw new RpcException({
        status: HttpStatus.NOT_FOUND,
        message: `Order ${paidOrderDto.orderId} not found`,
      });
    }

    if (existing.paid) {
      return existing;
    }

    return await this.prisma.order.update({
      where: { id: paidOrderDto.orderId },
      data: {
        status: 'PAID',
        paid: true,
        paidAt: new Date(),
        stripePaymentId: paidOrderDto.stripePaymentId,
        orderReceipts: {
          upsert: {
            create: {
              receipUrl: paidOrderDto.receipUrl,
            },
            update: {
              receipUrl: paidOrderDto.receipUrl,
            },
          },
        },
      },
      include: {
        orderItems: true,
        orderReceipts: true,
      },
    });
  }
}
