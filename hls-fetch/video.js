(async () => {
    const url = prompt("URL M3U8 autorizzato:");

    if (!url) return;

    const {
        Input,
        CustomPathedSource,
        BlobSource,
        HLS_FORMATS,
        MP4,
        Output,
        Mp4OutputFormat,
        BufferTarget,
        Conversion
    } = await import(
        "https://esm.sh/mediabunny@1.66.5"
    );

    const log = (...args) =>
        console.log("[CC HLS AV]", ...args);

    let input;
    let verification;
    let requests = 0;

    try {
        // 01 — HLS source

        input = new Input({
            formats: HLS_FORMATS,
            source: new CustomPathedSource(
                new URL(url).href,
                async ({ path }) => {
                    const response = await fetch(
                        new URL(path, url),
                        { credentials: "omit" }
                    );

                    if (!response.ok)
                        throw new Error(
                            `HTTP ${response.status}`
                        );

                    const blob = await response.blob();

                    const header = await blob
                        .slice(0, 16).text();

                    if (header.trimStart().startsWith("#EXTM3U")) {
                        const manifest = await blob.text();

                        const keys = manifest.match(
                            /^#EXT-X-(?:SESSION-)?KEY:.*$/gm
                        ) ?? [];

                        if (keys.some(key =>
                            !/\bMETHOD=NONE(?:,|$)/.test(key)
                        )) {
                            throw new Error(
                                "Encrypted HLS not supported"
                            );
                        }

                        if (
                            /#EXT-X-TARGETDURATION:/.test(manifest) &&
                            !manifest.includes("#EXT-X-ENDLIST")
                        ) {
                            throw new Error(
                                "Live stream: serve un PoC dedicato"
                            );
                        }
                    }

                    requests++;

                    return new BlobSource(blob);
                }
            )
        });

        // 02 — Track discovery

        const tracks = await input.getTracks();

        console.table(await Promise.all(
            tracks.map(async track => ({
                id: track.id,
                type: track.type,
                codec: await track.getCodec(),
                bitrate: await track.getBitrate()
            }))
        ));

        // 03 — MP4 muxer

        const target = new BufferTarget();

        const output = new Output({
            format: new Mp4OutputFormat(),
            target
        });

        const conversion = await Conversion.init({
            input,
            output,
            tracks: "primary",
            copy: {
                mode: "forced"
            }
        });

        const selected = conversion.utilizedTracks;

        if (
            !conversion.isValid ||
            !selected.some(t => t.type === "video") ||
            !selected.some(t => t.type === "audio")
        ) {
            console.table(conversion.discardedTracks);

            throw new Error(
                "Remux audio/video non disponibile"
            );
        }

        // 04 — Progress

        let last = -1;

        conversion.onProgress = progress => {
            const percent = Math.floor(progress * 100);

            if (percent !== last) {
                last = percent;
                log(`Remux ${percent}%`);
            }
        };

        // 05 — Remux senza ricodifica

        await conversion.execute();

        const mp4 = new Blob(
            [target.buffer],
            { type: "video/mp4" }
        );

        // 06 — Verifica indipendente

        verification = new Input({
            source: new BlobSource(mp4),
            formats: [MP4]
        });

        const video =
            await verification.getPrimaryVideoTrack();

        const audio =
            await verification.getPrimaryAudioTrack();

        if (!video || !audio)
            throw new Error("Missing output tracks");

        const hash = Array.from(new Uint8Array(
            await crypto.subtle.digest(
                "SHA-256",
                await mp4.arrayBuffer()
            )
        )).map(x =>
            x.toString(16).padStart(2, "0")
        ).join("");

        console.table({
            requests,
            container: "MP4",
            video_codec: await video.getCodec(),
            audio_codec: await audio.getCodec(),
            width: await video.getDisplayWidth(),
            height: await video.getDisplayHeight(),
            video_duration: await video.computeDuration(),
            audio_duration: await audio.computeDuration(),
            size_mb: (mp4.size / 1000000).toFixed(2),
            transcoding: false,
            sha256: hash,
            status: "EXPORT_READY"
        });

        // 07 — Export

        const objectUrl = URL.createObjectURL(mp4);

        const a = document.createElement("a");

        a.href = objectUrl;
        a.download = "cc-hls-av-poc.mp4";
        a.textContent = "Scarica MP4";

        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
            URL.revokeObjectURL(objectUrl);
            a.remove();
        }, 60000);

        log("COMPLETED");

    } finally {
        verification?.dispose();
        input?.dispose();
    }

})().catch(error =>
    console.error("[CC HLS AV] FAIL", error)
);