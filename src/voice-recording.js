/** Keeps a teacher's recording in the browser and previews it with the lesson. */
export function bindVoiceRecording({ open, preview, pauseClass }) {
  const toggle = document.getElementById('btnVoiceTrial');
  const panel = document.getElementById('voiceTrial');
  const script = document.getElementById('voiceRecordingScript').textContent.trim();
  const record = document.getElementById('btnRecordVoice');
  const choose = document.getElementById('btnChooseVoice');
  const fileInput = document.getElementById('voiceRecordingFile');
  const play = document.getElementById('btnPlayVoice');
  const lessonVoice = document.getElementById('lessonVoicePreview');
  const save = document.getElementById('saveVoiceRecording');
  const status = document.getElementById('voiceRecordingStatus');
  let recorder;
  let recordedUrl;
  let checkedLessonVoice = false;
  let waitingForMic = false;
  let processingAudio = false;
  let leaving = false;

  function updateControls() {
    const recording = recorder?.state === 'recording';
    record.textContent = recording ? '结束录音' : '开始录音';
    record.disabled = waitingForMic || processingAudio;
    choose.disabled = waitingForMic || processingAudio || recording;
    play.disabled = !recordedUrl || choose.disabled;
    save.hidden = !recordedUrl || choose.disabled;
  }

  async function useRecording(blob) {
    processingAudio = true;
    status.textContent = '正在准备录音…';
    updateControls();
    try {
      const wav = await prepareRecording(blob);
      if (leaving) return;
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      recordedUrl = URL.createObjectURL(wav);
      save.href = recordedUrl;
      status.textContent = '录音已就绪，可以在课堂中试听。';
    } catch {
      if (!leaving) status.textContent = '无法读取这段录音，请重新录制或选择另一段音频。';
    } finally {
      processingAudio = false;
      updateControls();
    }
  }

  function setExpanded(expanded) {
    panel.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (!expanded) stopRecording();
    else if (!checkedLessonVoice) checkLessonVoice();
  }

  async function checkLessonVoice() {
    checkedLessonVoice = true;
    try {
      const response = await fetch('./audio/teacher/condensation.json', { method: 'HEAD' });
      lessonVoice.hidden = !response.ok;
    } catch {
      checkedLessonVoice = false;
    }
  }

  function stopRecording() {
    if (recorder?.state !== 'recording') return;
    processingAudio = true;
    recorder.stop();
    updateControls();
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status.textContent = '当前浏览器无法直接录音。可以用手机录好，再选择录音文件。';
      return;
    }
    pauseClass();
    waitingForMic = true;
    status.textContent = '请允许浏览器使用麦克风。';
    updateControls();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (leaving || panel.hidden) {
        stream.getTracks().forEach(track => track.stop());
        status.textContent = '';
        return;
      }
      const capture = new MediaRecorder(stream);
      const chunks = [];
      let failed = false;
      recorder = capture;
      capture.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      capture.onerror = () => {
        failed = true;
        status.textContent = '录音中断了，请再录一次。';
      };
      capture.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        if (recorder === capture) recorder = undefined;
        if (leaving) return;
        processingAudio = false;
        if (failed) updateControls();
        else if (chunks.length) useRecording(new Blob(chunks, { type: capture.mimeType }));
        else {
          status.textContent = '这次没有录到声音，请再试一次。';
          updateControls();
        }
      };
      capture.start();
      status.textContent = '正在录音。像平时上课一样说，读完再点「结束录音」。';
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      recorder = undefined;
      status.textContent = '暂时无法使用麦克风。请检查浏览器权限，或选择录音文件。';
    } finally {
      waitingForMic = false;
      updateControls();
    }
  }

  toggle.addEventListener('click', () => setExpanded(panel.hidden));
  record.addEventListener('click', () => {
    if (recorder?.state === 'recording') stopRecording();
    else startRecording();
  });
  choose.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (file) useRecording(file);
  });
  play.addEventListener('click', () => {
    if (!recordedUrl) return;
    preview(script, {
      url: recordedUrl,
      onError() { status.textContent = '暂时无法播放这段录音，请再次试听。'; }
    });
  });
  window.addEventListener('pagehide', event => {
    leaving = !event.persisted;
    setExpanded(false);
    if (leaving && recordedUrl) URL.revokeObjectURL(recordedUrl);
  });
  setExpanded(open);
  updateControls();
}

// Writing a WAV supplies a known duration even when the recorder's WebM has none.
async function prepareRecording(blob) {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    if (audio.duration < 0.4) throw new Error('Recording too short');
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    const stride = channels.length * 2;
    const dataSize = audio.length * stride;
    const view = new DataView(new ArrayBuffer(44 + dataSize));
    const tag = (offset, text) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    tag(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    tag(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels.length, true);
    view.setUint32(24, audio.sampleRate, true);
    view.setUint32(28, audio.sampleRate * stride, true);
    view.setUint16(32, stride, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, dataSize, true);
    for (let frame = 0; frame < audio.length; frame++) {
      for (let channel = 0; channel < channels.length; channel++) {
        const sample = Math.max(-1, Math.min(1, channels[channel][frame]));
        view.setInt16(44 + frame * stride + channel * 2, sample * (sample < 0 ? 32768 : 32767), true);
      }
    }
    return new Blob([view.buffer], { type: 'audio/wav' });
  } finally {
    await context.close();
  }
}
