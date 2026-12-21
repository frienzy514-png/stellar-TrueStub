import { NotificationService } from './notification.service';
import { NotificationRepository } from '../repositories/notification.repository';
import * as Sentry from '@sentry/node';

jest.mock('@sentry/node', () => ({
  captureException: jest.fn(),
}));

jest.mock('../repositories/notification.repository');

const mockedCaptureException = Sentry.captureException as jest.Mock;

type MockRepo = jest.Mocked<NotificationRepository>;

const createMockRepo = (): MockRepo =>
  ({
    existsByEventId: jest.fn(),
    create: jest.fn(),
    deliver: jest.fn(),
    createDeadLetter: jest.fn(),
  }) as unknown as MockRepo;

const SECRET_API_KEY = 'sk_live_super_secret_api_key_12345';
const SECRET_TOKEN = 'bearer_token_abcdef_secret_98765';
const SECRET_PASSWORD = 'db_password_very_secret_xyz';

const originalEnv = process.env;

describe('NotificationService', () => {
  let repo: MockRepo;
  let service: NotificationService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    process.env = { ...originalEnv };
    process.env.EMAIL_PROVIDER = 'sendgrid';
    process.env.EMAIL_API_KEY = SECRET_API_KEY;
    process.env.EMAIL_AUTH_TOKEN = SECRET_TOKEN;
    process.env.SMTP_PASSWORD = SECRET_PASSWORD;

    repo = createMockRepo();
    repo.existsByEventId.mockResolvedValue(false);
    repo.create.mockImplementation(async (data: any) => ({
      id: 'notif-1',
      ...data,
    }));
    repo.deliver.mockResolvedValue({ success: true });
    repo.createDeadLetter.mockImplementation(async (data: any) => ({
      id: 'dead-1',
      ...data,
    }));

    service = new NotificationService(repo);
  });

  afterEach(() => {
    jest.useRealTimers();
    process.env = originalEnv;
  });

  const runWithTimers = async <T>(promise: Promise<T>): Promise<T> => {
    const resultPromise = promise;
    await jest.runAllTimersAsync();
    return resultPromise;
  };

  describe('happy path', () => {
    it('delivers a notification successfully', async () => {
      const result = await runWithTimers(
        service.sendNotification({
          eventId: 'evt-1',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: { orderId: 'order-1' },
        }),
      );

      expect(repo.existsByEventId).toHaveBeenCalledWith('evt-1');
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(repo.deliver).toHaveBeenCalledTimes(1);
      expect(repo.createDeadLetter).not.toHaveBeenCalled();
      expect(mockedCaptureException).not.toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('skips duplicate events that already exist', async () => {
      repo.existsByEventId.mockResolvedValue(true);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-dup',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.deliver).not.toHaveBeenCalled();
      expect(repo.createDeadLetter).not.toHaveBeenCalled();
    });
  });

  describe('transient provider failures', () => {
    it('retries 5xx failures up to MAX_DELIVERY_ATTEMPTS then dead-letters', async () => {
      const error = Object.assign(new Error('Provider 503 Service Unavailable'), {
        statusCode: 503,
      });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-5xx',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(NotificationService.MAX_DELIVERY_ATTEMPTS);
      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
      expect(mockedCaptureException).toHaveBeenCalled();
    });

    it('retries network failures then dead-letters', async () => {
      const error = Object.assign(new Error('ECONNRESET: network error'), {
        code: 'ECONNRESET',
      });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-net',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(NotificationService.MAX_DELIVERY_ATTEMPTS);
      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
      expect(mockedCaptureException).toHaveBeenCalled();
    });

    it('retries timeout failures then dead-letters', async () => {
      const error = Object.assign(new Error('Request timeout'), {
        code: 'ETIMEDOUT',
      });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-timeout',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(NotificationService.MAX_DELIVERY_ATTEMPTS);
      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
      expect(mockedCaptureException).toHaveBeenCalled();
    });

    it('succeeds after a transient failure on retry', async () => {
      const error = Object.assign(new Error('Provider 500'), { statusCode: 500 });
      repo.deliver
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ success: true });

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-recover',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(2);
      expect(repo.createDeadLetter).not.toHaveBeenCalled();
      expect(mockedCaptureException).not.toHaveBeenCalled();
    });

    it('applies backoff between retry attempts', async () => {
      const error = Object.assign(new Error('Provider 502'), { statusCode: 502 });
      repo.deliver.mockRejectedValue(error);

      const pending = service.sendNotification({
        eventId: 'evt-backoff',
        type: 'ORDER_CONFIRMED',
        recipient: 'user@example.com',
        payload: {},
      });

      // Allow microtasks to settle; first attempt should have run.
      await Promise.resolve();
      await Promise.resolve();
      expect(repo.deliver).toHaveBeenCalledTimes(1);

      // Advance timers to trigger the next attempt.
      await jest.advanceTimersByTimeAsync(1000);
      expect(repo.deliver.mock.calls.length).toBeGreaterThanOrEqual(2);

      await jest.runAllTimersAsync();
      await pending;

      expect(repo.deliver).toHaveBeenCalledTimes(NotificationService.MAX_DELIVERY_ATTEMPTS);
    });
  });

  describe('permanent 4xx failures', () => {
    it('does not retry 4xx failures and dead-letters immediately', async () => {
      const error = Object.assign(new Error('Provider 400 Bad Request'), {
        statusCode: 400,
      });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-4xx',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(1);
      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
      expect(mockedCaptureException).toHaveBeenCalled();
    });

    it('does not retry 404 failures', async () => {
      const error = Object.assign(new Error('Provider 404 Not Found'), {
        statusCode: 404,
      });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-404',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.deliver).toHaveBeenCalledTimes(1);
      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
    });
  });

  describe('financial escalation', () => {
    it.each([
      'PAYMENT_FAILED',
      'PAYMENT_SUCCEEDED',
      'REFUND_ISSUED',
      'INVOICE_OVERDUE',
    ])('marks %s dead-letter records as financial', async (type) => {
      const error = Object.assign(new Error('Provider 400'), { statusCode: 400 });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: `evt-${type}`,
          type,
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      expect(repo.createDeadLetter).toHaveBeenCalledTimes(1);
      const deadLetterArg = repo.createDeadLetter.mock.calls[0][0] as any;
      expect(deadLetterArg.isFinancial).toBe(true);
    });

    it('does not mark non-financial types as financial', async () => {
      const error = Object.assign(new Error('Provider 400'), { statusCode: 400 });
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-marketing',
          type: 'MARKETING_PROMO',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      const deadLetterArg = repo.createDeadLetter.mock.calls[0][0] as any;
      expect(deadLetterArg.isFinancial).toBe(false);
    });
  });

  describe('safe error surfacing', () => {
    it('does not leak secrets in dead-letter reasons or logged messages', async () => {
      const logSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
      const logSpy2 = jest.spyOn(console, 'log').mockImplementation(() => {});

      const error = Object.assign(
        new Error(
          `Provider 400: invalid key ${SECRET_API_KEY} token ${SECRET_TOKEN} password ${SECRET_PASSWORD}`,
        ),
        { statusCode: 400 },
      );
      repo.deliver.mockRejectedValue(error);

      await runWithTimers(
        service.sendNotification({
          eventId: 'evt-secret',
          type: 'ORDER_CONFIRMED',
          recipient: 'user@example.com',
          payload: {},
        }),
      );

      const deadLetterArg = repo.createDeadLetter.mock.calls[0][0] as any;
      const reason = JSON.stringify(deadLetterArg ?? {});

      expect(reason).not.toContain(SECRET_API_KEY);
      expect(reason).not.toContain(SECRET_TOKEN);
      expect(reason).not.toContain(SECRET_PASSWORD);

      const allLogs = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...infoSpy.mock.calls,
        ...logSpy2.mock.calls,
      ]
        .map((args) => args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
        .join('\n');

      expect(allLogs).not.toContain(SECRET_API_KEY);
      expect(allLogs).not.toContain(SECRET_TOKEN);
      expect(allLogs).not.toContain(SECRET_PASSWORD);

      logSpy.mockRestore();
      warnSpy.mockRestore();
      infoSpy.mockRestore();
      logSpy2.mockRestore();
    });

    it('captures the exception without throwing out of sendNotification', async () => {
      const error = Object.assign(new Error('Provider 500'), { statusCode: 500 });
      repo.deliver.mockRejectedValue(error);

      await expect(
        runWithTimers(
          service.sendNotification({
            eventId: 'evt-no-throw',
            type: 'ORDER_CONFIRMED',
            recipient: 'user@example.com',
            payload: {},
          }),
        ),
      ).resolves.toBeDefined();

      expect(mockedCaptureException).toHaveBeenCalled();
    });
  });

  describe('EMAIL_PROVIDER unset', () => {
    it('skips delivery without throwing when EMAIL_PROVIDER is unset', async () => {
      delete process.env.EMAIL_PROVIDER;

      await expect(
        runWithTimers(
          service.sendNotification({
            eventId: 'evt-no-provider',
            type: 'ORDER_CONFIRMED',
            recipient: 'user@example.com',
            payload: {},
          }),
        ),
      ).resolves.toBeDefined();

      expect(repo.deliver).not.toHaveBeenCalled();
      expect(repo.createDeadLetter).not.toHaveBeenCalled();
      expect(mockedCaptureException).not.toHaveBeenCalled();
    });
  });
});