import { Controller, ParseUUIDPipe } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderPaginationDto } from './dto/order-paginations.dto';
import { CancelOrderDto, ChangeOrderStatusDto } from './dto';
import { PaidOrderDto } from './dto/paid-order-dto';

@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @MessagePattern('createOrder')
  async create(@Payload() createOrderDto: CreateOrderDto) {
    const order = await this.ordersService.create(createOrderDto);
    const paymentSession = await this.ordersService.createPaymentSession(order);
    return { order, paymentSession };
  }

  @MessagePattern('findAllOrders')
  findAll(@Payload() orderPaginationDto: OrderPaginationDto) {
    return this.ordersService.findAll(orderPaginationDto);
  }

  @MessagePattern('findUserRentalHistory')
  findUserHistory(@Payload() payload: { userId: string } | string) {
    const userId = typeof payload === 'string' ? payload : payload.userId;
    return this.ordersService.findUserHistory(userId);
  }

  @MessagePattern('findOneOrder')
  findOne(@Payload('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(id);
  }

  @MessagePattern('cancelOrder')
  cancel(@Payload() cancelOrderDto: CancelOrderDto) {
    return this.ordersService.cancelOrder(cancelOrderDto);
  }

  @MessagePattern('changeOrderStatus')
  update(@Payload() changeOrderStatus: ChangeOrderStatusDto) {
    return this.ordersService.changeOrderStatus(changeOrderStatus);
  }

  @EventPattern('payment.succeeded')
  paidOrder(@Payload() paidOrderDto: PaidOrderDto) {
    return this.ordersService.paidOrder(paidOrderDto);
  }
}
