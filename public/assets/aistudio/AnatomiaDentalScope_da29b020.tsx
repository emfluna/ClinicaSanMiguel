import { useEffect, useId, useRef, useState } from "react";

type Props = {
  viewerUrl: string;
  onCapture?: (photo: File) => void;
};

export default function AnatomiaDentalScope({ viewerUrl, onCapture }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const request = useRef<{ id: string; timer: number } | null>(null);
  const viewerId = useId();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const viewerOrigin = new URL(viewerUrl, window.location.href).origin;

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.origin !== viewerOrigin) return;
      const data = event.data;
      if (!request.current || data?.type !== "dental-scope:capture-result" || data.id !== request.current.id) return;

      window.clearTimeout(request.current.timer);
      request.current = null;
      setWaiting(false);
      if (!(data.image instanceof Blob) || data.image.type !== "image/png" || !data.image.size) {
        setError("No se pudo capturar. Espera a que cargue el modelo y vuelve a intentarlo.");
        return;
      }

      const capture = new File([data.image], "anatomia-3d.png", { type: "image/png" });
      setPhoto(capture);
      onCapture?.(capture);
    }

    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
    };
  }, [viewerOrigin, onCapture]);

  useEffect(() => () => {
    if (request.current) window.clearTimeout(request.current.timer);
    request.current = null;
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
    setError("");
    setWaiting(true);
    request.current = {
      id,
      timer: window.setTimeout(() => {
        request.current = null;
        setWaiting(false);
        setError("El visor no respondió. Comprueba que la URL abra la versión del visor con captura.");
      }, 10000),
    };
    child.postMessage({ type: "dental-scope:capture", id }, viewerOrigin);
  }

  return (
    <section aria-label="Visor de anatomía dental">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <button type="button" onClick={capture} disabled={waiting} aria-controls={viewerId}>
          {waiting ? "Capturando…" : "Capturar foto"}
        </button>
        {preview && <a href={preview} download="anatomia-3d.png">Descargar foto</a>}
        <a href={viewerUrl} target="_blank" rel="noopener noreferrer">Abrir visor en otra pestaña</a>
      </div>
      {error && <p role="alert">{error}</p>}
      <iframe
        ref={frame}
        id={viewerId}
        title="Dental Scope · Anatomía dental en 3D"
        src={viewerUrl}
        referrerPolicy="origin"
        allowFullScreen
        style={{ display: "block", width: "100%", height: "75dvh", minHeight: 460, border: 0 }}
      />
      {preview && (
        <img src={preview} alt="Última captura de la anatomía 3D"
          style={{ display: "block", maxWidth: "100%", maxHeight: 240, marginTop: 12 }} />
      )}
    </section>
  );
}
