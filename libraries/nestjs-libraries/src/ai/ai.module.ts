// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/ai/ai.module.ts
// NetAmplify — AiModule (provides AiService to postcards/publish modules).

import { Module } from '@nestjs/common';
import { AiService } from './ai.service';

@Module({
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
