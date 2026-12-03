import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const CancelSubscriptionSchema = z.object({
  cancel_immediately: z.boolean().optional(),
});

export class CancelSubscriptionDto extends createZodDto(CancelSubscriptionSchema) {}
