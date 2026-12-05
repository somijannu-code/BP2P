'use client';

// =============================================================================
// Phase 58.6 (ADR-001): Identity verification step (DigiLocker consent + live photo)
// - Aadhaar is voluntary: leaving consent unticked routes the customer to an
//   officer-reviewed alternative (another document or video KYC).
// - The live photo is captured from the camera on explicit user action. In this
//   sandbox it never leaves the device: only a one-time capture reference is sent.
// =============================================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, RefreshCw, ShieldCheck, VideoOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface IdentityVerificationValue {
  aadhaarConsent: boolean;
  livePhotoCaptureRef?: string;
}

interface Props {
  value: IdentityVerificationValue;
  onChange: (next: IdentityVerificationValue) => void;
}

type CameraState = 'idle' | 'starting' | 'live' | 'captured' | 'denied' | 'unavailable';

function newCaptureRef(): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `LIVE-${rnd}`;
}

export function IdentityVerificationStep({ value, onChange }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<CameraState>(value.livePhotoCaptureRef ? 'captured' : 'idle');
  const [preview, setPreview] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (camera === 'live' && video && streamRef.current && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
      void video.play().catch(() => undefined);
    }
  }, [camera]);

  const startCamera = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCamera('unavailable');
      return;
    }
    setCamera('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      setCamera('live'); // the effect below attaches the stream once the <video> element is rendered
    } catch (err: any) {
      setCamera(err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    setPreview(canvas.toDataURL('image/jpeg', 0.8)); // kept in memory for the preview only
    stopCamera();
    setCamera('captured');
    onChange({ ...value, livePhotoCaptureRef: newCaptureRef() });
  };

  const retake = () => {
    setPreview(null);
    onChange({ ...value, livePhotoCaptureRef: undefined });
    void startCamera();
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Verify your identity</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-prose">
          We confirm your PAN with the Income Tax Department and, with your permission, fetch your Aadhaar from
          DigiLocker. Your name, date of birth and address are taken from these records, not typed in.
        </p>
      </div>

      <fieldset className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
        <legend className="px-1 text-xs font-semibold text-slate-900 dark:text-slate-100">Aadhaar via DigiLocker</legend>
        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-800 dark:text-slate-200">
          <input
            type="checkbox"
            name="aadhaarConsent"
            checked={value.aadhaarConsent}
            onChange={(e) => onChange({ ...value, aadhaarConsent: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500"
          />
          <span>
            I allow Bankscart to fetch my Aadhaar e-document from DigiLocker for KYC. Only the last 4 digits of my
            Aadhaar number are stored.
          </span>
        </label>
        {!value.aadhaarConsent && (
          <p className="text-xs text-slate-600 dark:text-slate-400 pl-7" role="note">
            Using Aadhaar is optional. If you leave this unticked, a KYC officer will contact you to verify another
            official document or arrange a video KYC call. Your application will be reviewed before you can lend or
            borrow.
          </p>
        )}
      </fieldset>

      <fieldset className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
        <legend className="px-1 text-xs font-semibold text-slate-900 dark:text-slate-100">Live photo</legend>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-prose">
          Take a photo now so we can match it with your Aadhaar photo. Face the camera in good light.
        </p>

        <div aria-live="polite" className="space-y-3">
          {camera === 'live' && (
            <video
              ref={videoRef}
              muted
              playsInline
              aria-label="Camera preview"
              className="w-full max-w-xs aspect-[4/3] rounded-lg bg-slate-900 object-cover"
            />
          )}
          {camera === 'captured' && (
            <div className="flex items-center gap-3">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Your captured photo" width={96} height={72} className="w-24 h-[72px] rounded-md object-cover" />
              ) : null}
              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Photo taken
              </p>
            </div>
          )}
          {camera === 'denied' && (
            <p role="alert" className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300">
              <VideoOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              Camera access was blocked. Allow camera access for this site in your browser settings, then try again.
              You can also continue without a photo; a KYC officer will then review your application.
            </p>
          )}
          {camera === 'unavailable' && (
            <p role="alert" className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300">
              <VideoOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              No camera was found on this device. Continue on a phone, or continue without a photo for officer review.
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {(camera === 'idle' || camera === 'denied' || camera === 'unavailable' || camera === 'starting') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={camera === 'starting'}
              leftIcon={<Camera className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={startCamera}
            >
              {camera === 'idle' || camera === 'starting' ? 'Open camera' : 'Try camera again'}
            </Button>
          )}
          {camera === 'live' && (
            <Button type="button" variant="primary" size="sm" leftIcon={<Camera className="w-3.5 h-3.5" aria-hidden="true" />} onClick={capture}>
              Take photo
            </Button>
          )}
          {camera === 'captured' && (
            <Button type="button" variant="ghost" size="sm" leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />} onClick={retake}>
              Retake photo
            </Button>
          )}
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          Sandbox: your photo stays on this device. Only a one-time reference is sent to the verification service.
        </p>
      </fieldset>
    </div>
  );
}
