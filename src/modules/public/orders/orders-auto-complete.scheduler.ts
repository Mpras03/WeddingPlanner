import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OrdersService } from './orders.service';

// Memeriksa order yang menunggu konfirmasi customer melewati batas waktunya. Per jam sudah cukup
// karena batasnya hitungan hari; hasil kerjanya idempoten (lihat OrdersService.autoCompleteOverdueOrders).
@Injectable()
export class OrdersAutoCompleteScheduler {
  private readonly logger = new Logger(OrdersAutoCompleteScheduler.name);

  constructor(private readonly ordersService: OrdersService) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleAutoComplete(): Promise<void> {
    try {
      const completed = await this.ordersService.autoCompleteOverdueOrders();
      if (completed > 0) {
        this.logger.log(`${completed} order otomatis diselesaikan`);
      }
    } catch (error: any) {
      this.logger.error(
        `Auto-complete order gagal: ${error.message}`,
        error.stack,
      );
    }
  }
}
