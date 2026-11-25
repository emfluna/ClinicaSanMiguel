import React, { useEffect, useId, useRef, useState } from 'react';

type Props = {
  viewerUrl: string;
  onCapture?: (photo: File) => void;
};

export default function AnatomiaDentalScope({ viewerUrl, onCapture }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const request = useRef<{ id: string; timer: number } | null>(null);
  const viewerId = useId();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const viewerOrigin = new URL(viewerUrl, window.location.href).origin;

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.origin !== viewerOrigin) return;
      const data = event.data;
      if (!request.current || data?.type !== 'dental-scope:capture-result' || data.id !== request.current.id) return;

      window.clearTimeout(request.current.timer);
      request.current = null;
      setWaiting(false);
      if (!(data.image instanceof Blob) || data.image.type !== 'image/png' || !data.image.size) {
        setError('No se pudo capturar. Espera a que cargue el modelo y vuelve a intentarlo.');
        return;
      }

      const capture = new File([data.image], 'anatomia-3d.png', { type: 'image/png' });
      setPhoto(capture);
      onCapture?.(capture);
    }

    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
    };
  }, [viewerOrigin, onCapture]);

  useEffect(() => {
    return () => {
      if (request.current) window.clearTimeout(request.current.timer);
      request.current = null;
    };
  }, []);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function capture() {
    const child = frame.current?.contentWindow;
    if (!child || request.current) return;
    const id = crypto.randomUUID();
    setError('');
    setWaiting(true);
    request.current = {
      id,
      timer: window.setTimeout(() => {
        request.current = null;
        setWaiting(false);
        setError('El visor no respondió. Comprueba que la URL abra la versión del visor con captura.');
      }, 10000),
    };
    child.postMessage({ type: 'dental-scope:capture', id }, viewerOrigin);
  }

  return (
    <section
      aria-label="Visor de anatomía dental"
      className="w-full rounded-3xl p-3 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-3"
    >
      <div className="flex flex-wrap gap-3 items-center">
        <button
          type="button"
          onClick={capture}
          disabled={waiting}
          aria-controls={viewerId}
          className="h-10 px-4 rounded-xl bg-primary hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider shadow-sm transition-colors flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-base">photo_camera</span>
          {waiting ? 'Capturando…' : 'Capturar foto'}
        </button>

        {preview && (
          <a
            href={preview}
            download="anatomia-3d.png"
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-base">download</span>
            Descargar foto
          </a>
        )}

        <a
          href={viewerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="h-10 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-colors flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-base">open_in_new</span>
          Abrir visor en otra pestaña
        </a>
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2"
        >
          {error}
        </p>
      )}

      <iframe
        ref={frame}
        id={viewerId}
        title="Dental Scope · Anatomía dental en 3D"
        src={viewerUrl}
        referrerPolicy="origin"
        allowFullScreen
        className="block w-full h-[80dvh] min-h-[580px] border-0 rounded-2xl bg-slate-950/5"
      />

      {preview && (
        <img
          src={preview}
          alt="Última captura de la anatomía 3D"
          className="block max-w-full max-h-[240px] mt-3 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-md"
        />
      )}
    </section>
  );
}
