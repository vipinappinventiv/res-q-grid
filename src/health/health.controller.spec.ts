import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let moduleRef: TestingModule;
  let controller: HealthController;

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('reports the process as live', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
  });
});
