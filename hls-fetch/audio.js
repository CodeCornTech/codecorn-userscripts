(async () => {
    const manifestUrl = prompt("URL manifest HLS autorizzato:");

    if (!manifestUrl) return;

    const { Parser } = await import(
        "https://esm.sh/m3u8-parser@7.2.0"
    );

    const { Mp3Encoder } = await import(
        "https://esm.sh/@breezystack/lamejs@1.2.7"
    );

    const log = (...args) =>
        console.log("[CC HLS POC]", ...args);

    // 01 — Manifest

    const response = await fetch(manifestUrl, {
        credentials: "omit"
    });

    if (!response.ok)
        throw new Error(`Manifest HTTP ${response.status}`);

    const parser = new Parser();

    parser.push(await response.text());
    parser.end();

    const manifest = parser.manifest;
    const segments = manifest.segments ?? [];
    const base = response.url;

    if (!segments.length)
        throw new Error("Serve una media playlist, non una master playlist");

    if (!manifest.endList)
        throw new Error("Playlist VOD non completa");

    if (segments.some(s => s.key && s.key.method !== "NONE"))
        throw new Error("Stream cifrato: operazione interrotta");

    if (segments.some(s => s.byterange || s.map?.byterange || s.discontinuity))
        throw new Error("Playlist non supportata da questo PoC");

    const init = segments[0].map?.uri;

    if (!init)
        throw new Error("Initialization segment fMP4 assente");

    if (segments.some(s => s.map?.uri !== init))
        throw new Error("Initialization segment non uniforme");

    log("Manifest parsed", {
        segments: segments.length,
        duration: segments.reduce((t, s) => t + s.duration, 0)
    });

    // 02 — Acquisizione segmenti autorizzati

    const getBytes = async uri => {
        const res = await fetch(new URL(uri, base), {
            credentials: "omit"
        });

        if (!res.ok)
            throw new Error(`Segment HTTP ${res.status}`);

        return new Uint8Array(await res.arrayBuffer());
    };

    const chunks = [await getBytes(init)];

    for (let i = 0; i < segments.length; i++) {
        chunks.push(await getBytes(segments[i].uri));

        if (i % 25 === 0 || i === segments.length - 1)
            log(`Segments: ${i + 1}/${segments.length}`);
    }

    // 03 — Ricostruzione AAC/fMP4

    const m4a = new Blob(chunks, {
        type: "audio/mp4"
    });

    log("M4A reconstructed", m4a.size);

    chunks.length = 0;

    // 04 — Decodifica PCM

    const context = new OfflineAudioContext(
        1, 1, 44100
    );

    const pcm = await context.decodeAudioData(
        await m4a.arrayBuffer()
    );

    const channels = Math.min(pcm.numberOfChannels, 2);

    log("PCM decoded", {
        duration: pcm.duration,
        sampleRate: pcm.sampleRate,
        channels
    });

    // 05 — MP3 encoding

    const encoder = new Mp3Encoder(
        channels,
        pcm.sampleRate,
        128
    );

    const left = pcm.getChannelData(0);
    const right = channels === 2
        ? pcm.getChannelData(1)
        : null;

    const toInt16 = samples => Int16Array.from(
        samples,
        x => Math.round(
            Math.max(-1, Math.min(1, x)) * 32767
        )
    );

    const encoded = [];

    for (let i = 0; i < pcm.length; i += 1152) {
        const l = toInt16(left.subarray(i, i + 1152));

        const data = channels === 2
            ? encoder.encodeBuffer(
                l,
                toInt16(right.subarray(i, i + 1152))
              )
            : encoder.encodeBuffer(l);

        if (data.length)
            encoded.push(Uint8Array.from(data));

        if (i % (1152 * 1000) === 0) {
            log(`Encoding ${Math.round(i / pcm.length * 100)}%`);

            await new Promise(resolve =>
                setTimeout(resolve, 0)
            );
        }
    }

    encoded.push(Uint8Array.from(encoder.flush()));

    const mp3 = new Blob(encoded, {
        type: "audio/mpeg"
    });

    // 06 — SHA-256

    const sha256 = Array.from(new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            await mp3.arrayBuffer()
        )
    )).map(x => x.toString(16).padStart(2, "0")).join("");

    // 07 — Export

    const url = URL.createObjectURL(mp3);
    const a = document.createElement("a");

    a.href = url;
    a.download = "cc-hls-poc.mp3";
    a.textContent = "Download MP3";

    document.body.appendChild(a);
    a.click();

    console.table({
        segments: segments.length,
        duration: pcm.duration,
        sample_rate: pcm.sampleRate,
        channels,
        bitrate_kbps: 128,
        mp3_bytes: mp3.size,
        sha256,
        status: "EXPORT_READY"
    });

    log("COMPLETED");

})().catch(error =>
    console.error("[CC HLS POC] FAIL", error)
);