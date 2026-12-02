import { Logger } from '@nestjs/common';
import { handleStartupFailure } from './lifecycle';

describe('handleStartupFailure', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('logs an Error message and exits with status 1', () => {
    const errorSpy = jest
      .spyOn(Logger, 'error')
      .mockImplementation(() => undefined);
    const exit = jest.fn();
    const error = new Error('port in use');

    handleStartupFailure(error, exit);

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      'port in use',
      error.stack,
      'Bootstrap',
    );
  });

  it('logs a string failure and exits with status 1', () => {
    const errorSpy = jest
      .spyOn(Logger, 'error')
      .mockImplementation(() => undefined);
    const exit = jest.fn();

    handleStartupFailure('listen failed', exit);

    expect(exit).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      'listen failed',
      undefined,
      'Bootstrap',
    );
  });

  it('does not log an unknown thrown value', () => {
    const errorSpy = jest
      .spyOn(Logger, 'error')
      .mockImplementation(() => undefined);
    const exit = jest.fn();

    handleStartupFailure({ password: 'secret' }, exit);

    expect(exit).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      'Application failed to start',
      undefined,
      'Bootstrap',
    );
  });
});
