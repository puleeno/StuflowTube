/**
 * Hàng đợi render video.
 * Dựa trên packages/template-render-server/server/render-queue.ts của Remotion:
 * dùng @remotion/bundler + @remotion/renderer thay vì gọi lệnh CLI.
 * Mỗi job được xếp hàng, render lần lượt, báo tiến độ và huỷ được.
 */
import {bundle} from '@remotion/bundler';
import {makeCancelSignal, renderMedia, selectComposition} from '@remotion/renderer';

/**
 * @param {object} options
 * @param {string} options.entryPoint  File gốc của Remotion (src/index.ts)
 * @param {(job: any) => void} [options.onJobUpdate]  Gọi mỗi khi job đổi trạng thái/tiến độ
 */
export const makeRenderQueue = ({entryPoint, onJobUpdate}) => {
  /** @type {Map<string, any>} */
  const jobs = new Map();
  let queue = Promise.resolve();

  const processRender = async (job) => {
    if (job.cancelled) {
      job.status = 'cancelled';
      onJobUpdate?.(job);
      return;
    }

    const {cancel, cancelSignal} = makeCancelSignal();
    job.cancel = cancel;
    job.status = 'in-progress';
    job.stage = 'bundle';
    job.bundleProgress = 0;
    job.progress = 0;
    onJobUpdate?.(job);

    try {
      // Đóng gói lại mỗi lần render để lấy đúng ảnh/audio mới trong public/.
      const serveUrl = await bundle({
        entryPoint,
        onProgress: (progress) => {
          job.bundleProgress = progress;
          onJobUpdate?.(job);
        },
      });

      job.stage = 'render';
      const composition = await selectComposition({
        serveUrl,
        id: job.compositionId,
        inputProps: job.inputProps,
      });

      let lastPercent = -1;
      await renderMedia({
        cancelSignal,
        serveUrl,
        composition,
        inputProps: job.inputProps,
        codec: 'h264',
        imageFormat: 'jpeg',
        chromiumOptions: {gl: 'angle'},
        outputLocation: job.outputLocation,
        onProgress: ({progress}) => {
          job.progress = progress;
          const percent = Math.floor(progress * 100);
          if (percent !== lastPercent) {
            lastPercent = percent;
            onJobUpdate?.(job);
          }
        },
      });

      job.progress = 1;
      job.status = 'completed';
      onJobUpdate?.(job);
    } catch (error) {
      job.status = job.cancelled ? 'cancelled' : 'failed';
      job.error = error?.message ?? String(error);
      onJobUpdate?.(job);
    }
  };

  /**
   * @param {object} data
   * @param {string} data.jobId
   * @param {string} data.compositionId
   * @param {object} data.inputProps
   * @param {string} data.outputLocation
   */
  const createJob = (data) => {
    const job = {
      ...data,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      bundleProgress: 0,
      error: null,
      cancelled: false,
      cancel: null,
    };
    jobs.set(data.jobId, job);
    onJobUpdate?.(job);

    const run = queue.then(() => processRender(job));
    queue = run.catch(() => undefined);
    return job;
  };

  return {createJob, jobs};
};
