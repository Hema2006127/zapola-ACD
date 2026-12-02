import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { useLessonTracker } from '../lib/useLessonTracker';

let ytApiPromise = null;
function loadYouTubeApi() {
  if (typeof window === 'undefined') return Promise.reject();
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      resolve(window.YT);
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

// Watermark stays near the edges so it never sits over the lesson content (board / slides in the middle)
const WATERMARK_POSITIONS = [
  { top: '13%', right: '3%' },
  { top: '13%', left: '3%' },
  { bottom: '17%', left: '3%' },
  { bottom: '17%', right: '3%' },
];

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export default function ProtectedVideoPlayer({ lessonId, youtubeId, title, studentName, username }) {
  const tracker = useLessonTracker(lessonId);
  const containerRef = useRef(null);
  const mountRef = useRef(null);
  const playerRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [rate, setRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [wmIndex, setWmIndex] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef(null);

  // Move watermark periodically so it cannot be cropped out easily
  useEffect(() => {
    const id = setInterval(() => {
      setWmIndex((prev) => (prev + 1) % WATERMARK_POSITIONS.length);
    }, 4500);
    return () => clearInterval(id);
  }, []);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Initialize YouTube Player
  useEffect(() => {
    let active = true;
    setReady(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    loadYouTubeApi().then((YT) => {
      if (!active || !mountRef.current) return;

      mountRef.current.innerHTML = '';
      const playerHost = document.createElement('div');
      mountRef.current.appendChild(playerHost);

      playerRef.current = new YT.Player(playerHost, {
        host: 'https://www.youtube-nocookie.com',
        videoId: youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          rel: 0,
          iv_load_policy: 3,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (!active) return;
            setReady(true);
            setDuration(event.target.getDuration() || 0);
          },
          onStateChange: (event) => {
            if (!active) return;
            const state = event.data;
            setPlaying(state === YT.PlayerState.PLAYING);
            if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.PAUSED) {
              setDuration(event.target.getDuration() || 0);
            }
          },
        },
      });
    });

    return () => {
      active = false;
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [youtubeId]);

  // Poll playback progress while playing
  useEffect(() => {
    const interval = setInterval(() => {
      const p = playerRef.current;
      if (p && typeof p.getCurrentTime === 'function') {
        const t = p.getCurrentTime();
        const d = p.getDuration();
        if (!Number.isNaN(t)) setCurrentTime(t);
        if (d && !Number.isNaN(d)) setDuration(d);
      }
    }, 500);
    return () => clearInterval(interval);
  }, []);

  // Analytics: count only seconds the video is actually playing, and the furthest point reached
  useEffect(() => {
    const interval = setInterval(() => {
      const p = playerRef.current;
      if (!p || typeof p.getPlayerState !== 'function') return;
      if (p.getPlayerState() === 1 /* YT.PlayerState.PLAYING */) {
        tracker.addSeconds(1);
        tracker.setProgress(p.getCurrentTime() || 0, p.getDuration() || 0);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [tracker]);

  const bumpControls = () => {
    setControlsVisible(true);
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (playing) setControlsVisible(false);
    }, 3200);
  };

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p || !ready) return;
    bumpControls();
    if (playing) {
      p.pauseVideo();
    } else {
      p.playVideo();
    }
  };

  const seekBy = (delta) => {
    const p = playerRef.current;
    if (!p || !ready) return;
    bumpControls();
    const target = Math.max(0, Math.min(duration || 0, (p.getCurrentTime() || 0) + delta));
    p.seekTo(target, true);
    setCurrentTime(target);
  };

  const handleSeekChange = (e) => {
    const val = Number(e.target.value);
    setCurrentTime(val);
    if (playerRef.current && ready) {
      playerRef.current.seekTo(val, true);
    }
  };

  const toggleMute = () => {
    const p = playerRef.current;
    if (!p || !ready) return;
    if (muted) {
      p.unMute();
      setMuted(false);
    } else {
      p.mute();
      setMuted(true);
    }
  };

  const handleVolumeChange = (e) => {
    const val = Number(e.target.value);
    setVolume(val);
    if (playerRef.current && ready) {
      playerRef.current.setVolume(val);
      if (val === 0) {
        playerRef.current.mute();
        setMuted(true);
      } else {
        playerRef.current.unMute();
        setMuted(false);
      }
    }
  };

  const cycleRate = () => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(rate) + 1) % rates.length];
    setRate(next);
    if (playerRef.current && ready && typeof playerRef.current.setPlaybackRate === 'function') {
      playerRef.current.setPlaybackRate(next);
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement || document.webkitFullscreenElement) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      setPseudoFullscreen(false);
      return;
    }

    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      return;
    }

    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      } else {
        // Fallback for iOS Safari so watermark remains visible in full viewport
        setPseudoFullscreen(true);
      }
    } catch {
      setPseudoFullscreen(true);
    }
  };

  const posStyle = WATERMARK_POSITIONS[wmIndex];
  const isExpanded = isFullscreen || pseudoFullscreen;

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onMouseMove={bumpControls}
      onTouchStart={bumpControls}
      className="protected-surface"
      style={{
        position: pseudoFullscreen ? 'fixed' : 'relative',
        inset: pseudoFullscreen ? 0 : undefined,
        zIndex: pseudoFullscreen ? 9999 : 1,
        width: '100%',
        aspectRatio: isExpanded ? undefined : '16 / 9',
        height: isExpanded ? '100vh' : undefined,
        backgroundColor: '#09111b',
        borderRadius: isExpanded ? 0 : '18px',
        overflow: 'hidden',
        boxShadow: '0 20px 45px rgba(10, 20, 34, 0.28)',
        border: isExpanded ? 'none' : '1px solid rgba(196, 150, 58, 0.35)',
        direction: 'rtl',
      }}
    >
      {/* YouTube Iframe Mount */}
      <div
        ref={mountRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none', // Prevent direct clicks on YouTube share/logo/title
        }}
      />

      {/* Top Shield Overlay (masks YouTube top title/share strip when paused) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '62px',
          background: 'linear-gradient(180deg, rgba(9,17,27,0.88) 0%, rgba(9,17,27,0) 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 14px',
          zIndex: 5,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: 'rgba(18, 35, 56, 0.8)',
            border: '1px solid rgba(196, 150, 58, 0.45)',
            color: '#f5e6c3',
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '0.75rem',
            fontWeight: 700,
          }}
        >
          <ShieldCheck size={14} color="#e7cf96" />
          <span>منصة زعبوله • عرض محمي</span>
        </div>
        <div
          style={{
            color: 'rgba(255,255,255,0.75)',
            fontSize: '0.75rem',
            maxWidth: '50%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </div>
      </div>

      {/* Moving student-name watermark: faint text only (no box), kept near the edges */}
      <div
        aria-hidden="true"
        className="watermark-badge"
        style={{
          position: 'absolute',
          ...posStyle,
          zIndex: 8,
          pointerEvents: 'none',
          color: '#ffffff',
          fontSize: '0.74rem',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          transition: 'top 1.2s ease-in-out, bottom 1.2s ease-in-out, left 1.2s ease-in-out, right 1.2s ease-in-out',
        }}
      >
        @{username}
      </div>

      {/* Transparent Protective Glass Interaction Layer */}
      <div
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          position: 'absolute',
          inset: 0,
          bottom: '56px',
          zIndex: 7,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {!ready && (
          <div
            style={{
              background: 'rgba(9,17,27,0.75)',
              padding: '14px 20px',
              borderRadius: '14px',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '0.9rem',
            }}
          >
            <Loader2 size={20} className="spin-icon" />
            <span>جاري تحضير المشغل المحمي...</span>
          </div>
        )}
        {ready && !playing && (
          <div
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '50%',
              background: 'rgba(196, 150, 58, 0.92)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
              border: '2px solid rgba(255,255,255,0.65)',
            }}
          >
            <Play size={30} fill="#fff" style={{ marginRight: '-3px' }} />
          </div>
        )}
      </div>

      {/* Custom Classic-Modern Controls Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 10,
          background: 'linear-gradient(0deg, rgba(9,17,27,0.96) 0%, rgba(9,17,27,0.82) 72%, rgba(9,17,27,0) 100%)',
          padding: '18px 14px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          opacity: controlsVisible || !playing ? 1 : 0,
          transition: 'opacity 0.25s ease',
        }}
      >
        {/* Seek Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', direction: 'ltr' }}>
          <span style={{ color: '#cbd5e1', fontSize: '0.75rem', minWidth: '42px', textAlign: 'center' }}>
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={1}
            value={Math.min(currentTime, duration || 100)}
            onChange={handleSeekChange}
            className="seek-slider"
            aria-label="شريط التقديم والتأخير"
          />
          <span style={{ color: '#cbd5e1', fontSize: '0.75rem', minWidth: '42px', textAlign: 'center' }}>
            {formatTime(duration)}
          </span>
        </div>

        {/* Control Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onClick={togglePlay}
              title={playing ? 'إيقاف مؤقت' : 'تشغيل'}
              style={ctrlBtnStyle}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>

            <button type="button" onClick={() => seekBy(-10)} title="رجوع 10 ثواني" style={ctrlBtnStyle}>
              <RotateCcw size={16} />
              <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>10</span>
            </button>

            <button type="button" onClick={() => seekBy(10)} title="تقديم 10 ثواني" style={ctrlBtnStyle}>
              <RotateCw size={16} />
              <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>10</span>
            </button>

            <button type="button" onClick={toggleMute} title={muted ? 'تشغيل الصوت' : 'كتم الصوت'} style={ctrlBtnStyle}>
              {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={handleVolumeChange}
              aria-label="مستوى الصوت"
              style={{ width: '64px', accentColor: '#c4963a', cursor: 'pointer' }}
              className="hide-xs"
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={cycleRate}
              title="تغيير سرعة التشغيل"
              style={{
                ...ctrlBtnStyle,
                padding: '4px 10px',
                fontSize: '0.76rem',
                fontWeight: 700,
                border: '1px solid rgba(231, 207, 150, 0.35)',
                color: '#e7cf96',
              }}
            >
              {rate}x
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isExpanded ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              style={ctrlBtnStyle}
            >
              {isExpanded ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spinIcon { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .spin-icon { animation: spinIcon 1s linear infinite; }
        @media (max-width: 520px) { .hide-xs { display: none !important; } }
      `}</style>
    </div>
  );
}

const ctrlBtnStyle = {
  background: 'rgba(255,255,255,0.1)',
  color: '#ffffff',
  border: 'none',
  borderRadius: '8px',
  padding: '6px 8px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '4px',
};
