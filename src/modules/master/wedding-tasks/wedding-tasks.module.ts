import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WeddingTasksService } from './wedding-tasks.service';
import { WeddingTasksController } from './wedding-tasks.controller';
import { WeddingTask } from './entities/wedding-task.entity';
import { WeddingTaskSubtask } from './entities/wedding-task-subtask.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';
import { Order } from '../../public/orders/entities/order.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WeddingTask,
      WeddingTaskSubtask,
      CustomerProfile,
      Order,
    ]),
  ],
  providers: [WeddingTasksService],
  controllers: [WeddingTasksController],
  exports: [WeddingTasksService],
})
export class WeddingTasksModule {}
