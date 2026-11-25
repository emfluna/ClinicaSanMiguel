import { useState } from "react";

const originalViewer = "https://dental-scope.com/";

export default function AnatomiaDentalScope({
  viewerUrl = originalViewer,
}: { viewerUrl?: string }) {
  const [showViewer, setShowViewer] = useState(false);

  return (
    <section aria-label="Visor de anatomía dental">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <button type="button" onClick={() => setShowViewer(open => !open)}
          aria-expanded={showViewer} aria-controls="dental-scope-viewer">
          {showViewer ? "Cerrar vista integrada" : "Mostrar anatomía 3D"}
        </button>
        <a href={viewerUrl} target="_blank" rel="noopener noreferrer">
          Abrir Dental Scope en otra pestaña
        </a>
      </div>
      <div id="dental-scope-viewer" hidden={!showViewer}>
        {showViewer && (
          <iframe
            title="Dental Scope · Anatomía dental en 3D"
            src={viewerUrl}
            referrerPolicy="no-referrer"
            allowFullScreen
            style={{ display: "block", width: "100%", height: "75dvh", minHeight: 460, border: 0 }}
          />
        )}
      </div>
    </section>
  );
}
