import { Controller, HttpCode, Get } from '@nestjs/common';
import { DecodedIdToken } from 'firebase-admin/auth';

import { FirebaseUser, Auth } from '../../src';

@Controller('probe')
@Auth()
export class SessionProbeController {
  @HttpCode(200)
  @Get()
  read(@FirebaseUser() user: DecodedIdToken) {
    return { uid: user.uid };
  }
}
