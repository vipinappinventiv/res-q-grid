import { Test, TestingModule } from '@nestjs/testing';
import { APP_NAME } from '../constants/app.constants';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let moduleRef: TestingModule;
  let appController: AppController;

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = moduleRef.get(AppController);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  describe('root', () => {
    it('returns the running API status', () => {
      expect(appController.getStatus()).toEqual({
        name: APP_NAME,
      });
    });
  });
});
