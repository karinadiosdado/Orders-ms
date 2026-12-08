import { OrderStatus } from 'src/generated/prisma/enums';

export interface OrderWithProducts {
  orderItems: {
    name: string;
    movieTitle: string | null;
    movieId: string | null;
    productId: number;
    rentalDays: number;
    rentalDate: Date;
    returnDate: Date | null;
    quantity: number;
    price: number;
  }[];
  id: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  movieId: string | null;
  movieTitle: string | null;
  rentalDays: number;
  rentalDate: Date;
  returnDate: Date | null;
  totalAmount: number;
  totalItems: number;
  status: OrderStatus;
  paid: boolean;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
