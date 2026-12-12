import { ipcRenderer } from 'electron';

// 此预载只运行在空白编码页。主进程仅授权当前访客的标签页，绝不枚举桌面或屏幕。
ipcRenderer.once('encode', async (_event, frameRate: number, width: number, height: number) => {
  try {
    const video = document.createElement('video');
    video.muted = true;
    const sourceStream = await new Promise<MediaStream>((resolve, reject) => {
      addEventListener('start-recording', () => {
        navigator.mediaDevices.getDisplayMedia({ audio: false, video: { frameRate, width, height } }).then(resolve, reject);
      }, { once: true });
      ipcRenderer.send('prepared');
    });
    video.srcObject = sourceStream;
    await video.play();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false })!;
    let click: { x: number; y: number; time: number } | undefined;
    let key: { symbol: string; time: number } | undefined;
    ipcRenderer.on('press', (_event, x: number, y: number) => { click = { x, y, time: performance.now() }; });
    ipcRenderer.on('key', (_event, symbol: string) => { key = { symbol, time: performance.now() }; });
    function draw() {
      const now = performance.now();
      context.drawImage(video, 0, 0, width, height);
      if (click && now - click.time < 320) {
        context.beginPath();
        context.arc(click.x * width, click.y * height, 12 + (now - click.time) / 20, 0, Math.PI * 2);
        context.strokeStyle = '#ffffff';
        context.lineWidth = 3;
        context.fillStyle = '#15161a55';
        context.fill();
        context.stroke();
      }
      if (key && now - key.time < 500) {
        context.fillStyle = '#15161acc';
        context.fillRect(width / 2 - 32, height - 54, 64, 40);
        context.fillStyle = '#fff';
        context.textAlign = 'center';
        context.font = '23px system-ui';
        context.fillText(key.symbol, width / 2, height - 27);
      }
    }
    const stream = canvas.captureStream(frameRate);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 6_000_000 });
    let chunks = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      if (data.size) chunks = chunks.then(async () => { await ipcRenderer.invoke('chunk', await data.arrayBuffer()); });
    };
    recorder.onerror = () => ipcRenderer.send('failed');
    recorder.onstop = () => void chunks.then(() => ipcRenderer.send('finished'), () => ipcRenderer.send('failed'));
    recorder.start(1000);
    draw();
    const timer = window.setInterval(draw, 1000 / frameRate);
    ipcRenderer.once('stop', () => {
      clearInterval(timer);
      recorder.stop();
      for (const track of [...stream.getTracks(), ...sourceStream.getTracks()]) track.stop();
    });
    ipcRenderer.send('ready', { width, height });
  } catch { ipcRenderer.send('failed'); }
});
