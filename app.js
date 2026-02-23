const audioSourceSelect = document.getElementById('audioSource');
const audioOutputSelect = document.getElementById('audioOutput');
const recordBtn = document.getElementById('recordBtn');
const monitorToggle = document.getElementById('monitorToggle');
const canvas = document.getElementById('visualizer');
const canvasCtx = canvas.getContext('2d');
const recordingTimeDisplay = document.getElementById('recordingTime');
const statusDisplay = document.querySelector('.status');
const downloadArea = document.getElementById('downloadArea');

let audioContext;
let stream;
let mediaRecorder;
let chunks = [];
let sourceNode;
let analyser;
let monitorAudioElement; // Hidden audio element for monitoring
let recordingStartTime;
let recordingTimerInterval;
let isRecording = false;

// Hidden audio element for monitoring with setSinkId support
monitorAudioElement = new Audio();
monitorAudioElement.autoplay = true;

async function init() {
    try {
        await getAudioDevices();
    } catch (err) {
        console.error('Error initializing:', err);
        statusDisplay.textContent = 'Error: ' + err.message;
    }
}

async function getAudioDevices() {
    // 1. Request permission explicitly to ensure labels are visible
    try {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tempStream.getTracks().forEach(track => track.stop());
    } catch (e) {
        console.warn('Permission request failed', e);
        statusDisplay.textContent = "Check Microphone Permissions!";
    }

    // 2. Enumerate Devices
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter(device => device.kind === 'audioinput');
    const audioOutputs = devices.filter(device => device.kind === 'audiooutput');

    console.log("Inputs:", audioInputs);
    console.log("Outputs:", audioOutputs);

    // 3. Populate Inputs
    audioSourceSelect.innerHTML = '<option value="" disabled selected>Select Input (BlackHole)</option>';
    audioInputs.forEach(device => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Microphone ${device.deviceId.slice(0, 5)}...`;
        audioSourceSelect.appendChild(option);
    });
    audioSourceSelect.disabled = false;

    // 4. Populate Outputs
    if (audioOutputSelect) {
        audioOutputSelect.innerHTML = '<option value="" disabled selected>Select Monitor Output</option>';
        if (audioOutputs.length === 0) {
            const option = document.createElement('option');
            option.text = "No Outputs Found (Check Browser Config)";
            audioOutputSelect.appendChild(option);
        } else {
            audioOutputs.forEach(device => {
                const option = document.createElement('option');
                option.value = device.deviceId;
                option.text = device.label || `Speaker ${device.deviceId.slice(0, 5)}...`;
                audioOutputSelect.appendChild(option);
            });
        }
        audioOutputSelect.disabled = false;
    }
}

async function setupStream(deviceId) {
    if (audioContext) {
        await audioContext.close();
    }

    audioContext = new (window.AudioContext || window.webkitAudioContext)();

    // Strict constraints to get the exact device
    const constraints = {
        audio: {
            deviceId: { exact: deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
        }
    };

    try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        statusDisplay.textContent = 'Connected: ' + stream.getAudioTracks()[0].label;

        sourceNode = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();

        // --- Visualizer Path ---
        sourceNode.connect(analyser);

        // --- Monitor Path (HTML5 Audio Element) ---
        monitorAudioElement.srcObject = stream;
        monitorAudioElement.muted = !monitorToggle.checked;

        // Apply output device if already selected
        if (audioOutputSelect.value && typeof monitorAudioElement.setSinkId === 'function') {
            await monitorAudioElement.setSinkId(audioOutputSelect.value);
        } else if (audioOutputSelect.value) {
            console.warn("setSinkId not supported on this browser");
        }

        visualize();
        recordBtn.disabled = false;
    } catch (err) {
        console.error("Error accessing microphone:", err);
        statusDisplay.textContent = "Error: " + err.message;
    }
}

function visualize() {
    analyser.fftSize = 2048;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
        if (!audioContext) return;
        requestAnimationFrame(draw);

        analyser.getByteTimeDomainData(dataArray);

        canvasCtx.fillStyle = 'rgba(15, 15, 19, 1)';
        canvasCtx.fillRect(0, 0, canvas.width, canvas.height);

        canvasCtx.lineWidth = 2;
        canvasCtx.strokeStyle = '#00ff9d';
        canvasCtx.beginPath();

        const sliceWidth = canvas.width * 1.0 / bufferLength;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
            const v = dataArray[i] / 128.0;
            const y = v * canvas.height / 2;

            if (i === 0) {
                canvasCtx.moveTo(x, y);
            } else {
                canvasCtx.lineTo(x, y);
            }

            x += sliceWidth;
        }

        canvasCtx.lineTo(canvas.width, canvas.height / 2);
        canvasCtx.stroke();
    };

    draw();
}

// Event Listeners
audioSourceSelect.addEventListener('change', (e) => {
    if (e.target.value) {
        setupStream(e.target.value);
    }
});

monitorToggle.addEventListener('change', (e) => {
    monitorAudioElement.muted = !e.target.checked;
    if (e.target.checked && monitorAudioElement.paused) {
        monitorAudioElement.play().catch(e => console.error("Play error:", e));
    }
});

if (audioOutputSelect) {
    audioOutputSelect.addEventListener('change', async (e) => {
        if (e.target.value && typeof monitorAudioElement.setSinkId === 'function') {
            try {
                await monitorAudioElement.setSinkId(e.target.value);
                statusDisplay.textContent = 'Output set to: ' + e.target.options[e.target.selectedIndex].text;
            } catch (err) {
                console.error('Failed to set output:', err);
                statusDisplay.textContent = 'Output Error: ' + err.message;
            }
        }
    });
}

recordBtn.addEventListener('click', () => {
    if (!isRecording) {
        startRecording();
    } else {
        stopRecording();
    }
});

function startRecording() {
    chunks = [];
    mediaRecorder = new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => chunks.push(e.data);

    mediaRecorder.onstop = (e) => {
        const blob = new Blob(chunks, { 'type': 'audio/ogg; codecs=opus' });
        const audioURL = window.URL.createObjectURL(blob);

        const clipContainer = document.createElement('article');
        const audio = document.createElement('audio');
        const downloadLink = document.createElement('a');

        clipContainer.style.marginTop = "20px";
        clipContainer.style.background = "rgba(255,255,255,0.05)";
        clipContainer.style.padding = "10px";
        clipContainer.style.borderRadius = "10px";

        audio.controls = true;
        audio.src = audioURL;

        downloadLink.href = audioURL;
        downloadLink.download = `rec_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.ogg`;
        downloadLink.textContent = 'Download Recording';
        downloadLink.className = 'download-link';

        clipContainer.appendChild(audio);
        clipContainer.appendChild(downloadLink);
        downloadArea.prepend(clipContainer);
        downloadArea.classList.remove('hidden');
    };

    mediaRecorder.start();
    isRecording = true;
    recordBtn.textContent = 'Stop Recording';
    recordBtn.classList.add('recording');
    recordBtn.classList.remove('primary');

    recordingStartTime = Date.now();
    recordingTimeDisplay.classList.remove('hidden');
    recordingTimerInterval = setInterval(updateTimer, 1000);
}

function stopRecording() {
    mediaRecorder.stop();
    isRecording = false;
    recordBtn.textContent = 'Start Recording';
    recordBtn.classList.remove('recording');
    recordBtn.classList.add('primary');

    clearInterval(recordingTimerInterval);
    recordingTimeDisplay.classList.add('hidden');
    recordingTimeDisplay.textContent = '00:00';
}

function updateTimer() {
    const diff = Math.floor((Date.now() - recordingStartTime) / 1000);
    const m = Math.floor(diff / 60).toString().padStart(2, '0');
    const s = (diff % 60).toString().padStart(2, '0');
    recordingTimeDisplay.textContent = `${m}:${s}`;
}

function resizeCanvas() {
    canvas.width = canvas.parentElement.clientWidth;
    canvas.height = canvas.parentElement.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
setTimeout(resizeCanvas, 100);

init();
