import { RenderPreflight, summarizeRenderPreflight } from '../ffmpeg/render-preflight';
import { renderRequirementChecks } from '../ffmpeg/render-requirement-checks.testutil';
import { RenderPreflightService } from '../ffmpeg/render-preflight.service';
import { SystemSettingsService } from './system-settings.service';
import {
  RENDER_PREFLIGHT_INTERVAL_MS,
  RENDER_PREFLIGHT_RETRY_MS,
  WORKER_HEARTBEAT_INTERVAL_MS,
  WORKER_HEARTBEAT_KEY,
  WorkerHeartbeatService,
} from './worker-heartbeat.service';

const fakePreflight: RenderPreflight = summarizeRenderPreflight(
  [
    { id: 'ffmpeg', ok: true, version: '6.1.2' },
    { id: 'ffprobe', ok: true, version: '6.1.2' },
    { id: 'fonts', ok: true, version: '/usr/share/fonts/ttf-dejavu/DejaVuSans.ttf' },
    { id: 'browser', ok: false, version: null, detail: 'MC_RENDER_BROWSER não definido' },
    { id: 'remotion', ok: true },
    { id: 'compositor', ok: true },
    { id: 'templates', ok: true },
  ],
  '2026-10-12T00:00:00.000Z',
);

/** Os sete requisitos passando: o preflight que volta à hora. */
const passingPreflight: RenderPreflight = summarizeRenderPreflight(
  renderRequirementChecks(),
  '2026-10-12T00:00:00.000Z',
);

describe('WorkerHeartbeatService', () => {
  const originalWorkerOnly = process.env.WORKER_ONLY;
  let settings: { set: jest.Mock };
  let preflight: { run: jest.Mock };
  let service: WorkerHeartbeatService;

  beforeEach(() => {
    jest.useFakeTimers();
    settings = { set: jest.fn().mockResolvedValue(undefined) };
    preflight = { run: jest.fn().mockResolvedValue(fakePreflight) };
    service = new WorkerHeartbeatService(
      settings as unknown as SystemSettingsService,
      preflight as unknown as RenderPreflightService,
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    jest.useRealTimers();
    if (originalWorkerOnly === undefined) delete process.env.WORKER_ONLY;
    else process.env.WORKER_ONLY = originalWorkerOnly;
  });

  it('fora do worker (WORKER_ONLY != true) não bate nunca nem roda preflight', async () => {
    delete process.env.WORKER_ONLY;
    await service.onModuleInit();
    jest.advanceTimersByTime(WORKER_HEARTBEAT_INTERVAL_MS * 3);
    expect(settings.set).not.toHaveBeenCalled();
    expect(preflight.run).not.toHaveBeenCalled();
  });

  it('no worker: preflight no boot, primeiro batimento imediato com `render` + um a cada 15s', async () => {
    process.env.WORKER_ONLY = 'true';
    await service.onModuleInit();
    expect(preflight.run).toHaveBeenCalledTimes(1);
    expect(settings.set).toHaveBeenCalledTimes(1); // imediato, antes do intervalo

    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    expect(settings.set).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    expect(settings.set).toHaveBeenCalledTimes(3);

    const [key, value] = settings.set.mock.calls[0];
    expect(key).toBe(WORKER_HEARTBEAT_KEY);
    expect(value).toEqual({ at: expect.any(String), pid: process.pid, render: fakePreflight });
    expect(Number.isNaN(Date.parse(value.at))).toBe(false); // ISO válido
    expect(value.render.formats.talking_art.available).toBe(true);
    expect(value.render.formats.offer_carousel.missing).toEqual(['browser']);
  });

  it('preflight é refeito a cada hora e o batimento seguinte carrega o novo resultado', async () => {
    process.env.WORKER_ONLY = 'true';
    preflight.run.mockResolvedValue(passingPreflight);
    await service.onModuleInit();
    const updated = { ...passingPreflight, checkedAt: '2026-10-12T01:00:00.000Z' };
    preflight.run.mockResolvedValue(updated);
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS);
    expect(preflight.run).toHaveBeenCalledTimes(2);
    // o batimento que dispara no MESMO instante do preflight ainda leva o resultado antigo;
    // o seguinte (15s depois) já carrega o novo
    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    const last = settings.set.mock.calls.at(-1)?.[1];
    expect(last.render.checkedAt).toBe('2026-10-12T01:00:00.000Z');
  });

  it('preflight que falha não impede o batimento (render ausente)', async () => {
    process.env.WORKER_ONLY = 'true';
    preflight.run.mockRejectedValue(new Error('spawn travou'));
    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(settings.set).toHaveBeenCalledTimes(1);
    expect(settings.set.mock.calls[0][1]).toEqual({ at: expect.any(String), pid: process.pid });
  });

  it('erro no set não derruba o worker nem para o timer', async () => {
    process.env.WORKER_ONLY = 'true';
    settings.set.mockRejectedValue(new Error('postgres piscou'));
    await expect(service.onModuleInit()).resolves.toBeUndefined();

    settings.set.mockResolvedValue(undefined);
    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    expect(settings.set).toHaveBeenCalledTimes(2); // continuou batendo
  });
});

/** Spec render-preflight — "Repetição do preflight" (change 63, D-3 (b)). */
describe('WorkerHeartbeatService — repetição do preflight', () => {
  const originalWorkerOnly = process.env.WORKER_ONLY;
  let settings: { set: jest.Mock };
  let preflight: { run: jest.Mock };
  let service: WorkerHeartbeatService;
  /** Um batimento e um temporizador de preflight: nada além disso pode ficar armado. */
  const ARMED_TIMERS = 2;

  beforeEach(() => {
    jest.useFakeTimers();
    process.env.WORKER_ONLY = 'true';
    settings = { set: jest.fn().mockResolvedValue(undefined) };
    preflight = { run: jest.fn() };
    service = new WorkerHeartbeatService(
      settings as unknown as SystemSettingsService,
      preflight as unknown as RenderPreflightService,
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    jest.useRealTimers();
    if (originalWorkerOnly === undefined) delete process.env.WORKER_ONLY;
    else process.env.WORKER_ONLY = originalWorkerOnly;
  });

  const lastRender = () => settings.set.mock.calls.at(-1)?.[1].render as RenderPreflight;

  it('falha passageira: a repetição de 5 min passa, o spot volta e a seguinte é a da hora', async () => {
    preflight.run.mockResolvedValueOnce(fakePreflight).mockResolvedValue(passingPreflight);
    await service.onModuleInit();
    expect(lastRender().formats.offer_carousel.available).toBe(false);

    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS - 1);
    expect(preflight.run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(preflight.run).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    expect(lastRender().formats.spot.available).toBe(true);

    // tudo passou: a repetição seguinte NÃO é a de 5 min
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS - RENDER_PREFLIGHT_RETRY_MS);
    expect(preflight.run).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS);
    expect(preflight.run).toHaveBeenCalledTimes(3);
  });

  it('falha permanente: repete a cada 5 min, sem acumular temporizadores', async () => {
    preflight.run.mockResolvedValue(fakePreflight);
    await service.onModuleInit();
    expect(jest.getTimerCount()).toBe(ARMED_TIMERS);

    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS * 4);
    expect(preflight.run).toHaveBeenCalledTimes(5);
    expect(jest.getTimerCount()).toBe(ARMED_TIMERS);
  });

  it('tudo passa: a próxima execução é a de uma hora depois, não a de 5 minutos', async () => {
    preflight.run.mockResolvedValue(passingPreflight);
    await service.onModuleInit();
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS * 2);
    expect(preflight.run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS);
    expect(preflight.run).toHaveBeenCalledTimes(2);
  });

  it('execução ainda em andamento: a hora da repetição chega e a nova não começa em paralelo', async () => {
    let release: (value: RenderPreflight) => void = () => undefined;
    preflight.run
      .mockResolvedValueOnce(passingPreflight)
      .mockImplementationOnce(() => new Promise<RenderPreflight>((resolve) => (release = resolve)))
      .mockResolvedValue(passingPreflight);
    await service.onModuleInit();
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS);
    expect(preflight.run).toHaveBeenCalledTimes(2); // a segunda está pendurada

    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS * 3);
    expect(preflight.run).toHaveBeenCalledTimes(2);

    release(passingPreflight);
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS);
    expect(preflight.run).toHaveBeenCalledTimes(3);
  });

  it('preflight que lança também repete em 5 min, mantendo o último resultado', async () => {
    preflight.run.mockResolvedValueOnce(passingPreflight).mockRejectedValueOnce(new Error('x'));
    preflight.run.mockResolvedValue(passingPreflight);
    await service.onModuleInit();
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_INTERVAL_MS);
    expect(preflight.run).toHaveBeenCalledTimes(2); // lançou
    await jest.advanceTimersByTimeAsync(WORKER_HEARTBEAT_INTERVAL_MS);
    expect(lastRender()).toEqual(passingPreflight); // o batimento segue com o último resultado
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS);
    expect(preflight.run).toHaveBeenCalledTimes(3);
  });

  it('onModuleDestroy limpa o temporizador do preflight, e a execução em voo não rearma depois', async () => {
    let release: (value: RenderPreflight) => void = () => undefined;
    preflight.run
      .mockResolvedValueOnce(fakePreflight)
      .mockImplementationOnce(() => new Promise<RenderPreflight>((resolve) => (release = resolve)));
    await service.onModuleInit();
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS); // segunda execução em voo

    service.onModuleDestroy();
    release(fakePreflight);
    await jest.advanceTimersByTimeAsync(RENDER_PREFLIGHT_RETRY_MS * 3);
    expect(preflight.run).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });
});
