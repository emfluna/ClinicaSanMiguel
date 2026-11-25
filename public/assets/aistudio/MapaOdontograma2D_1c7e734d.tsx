import { useState } from "react";
import { OdontogramShell, exportImage } from "react-advanced-odontogram";
import "react-advanced-odontogram/style.css";

type MapaOdontograma2DProps = {
  darkMode?: boolean;
  showCaptureButton?: boolean;
};

export async function descargarMapaOdontograma2D() {
  await exportImage("png");
}

/** Vista local de prueba. Montar una sola instancia de este editor por página. */
export default function MapaOdontograma2D({
  darkMode = true,
  showCaptureButton = true,
}: MapaOdontograma2DProps) {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");

  async function capture() {
    setCapturing(true);
    setError("");
    try {
      await descargarMapaOdontograma2D();
    } catch {
      setError("No se pudo descargar el mapa. Espera a que se muestre el odontograma y vuelve a intentar.");
    } finally {
      setCapturing(false);
    }
  }

  return (
    <section aria-label="Mapa odontológico 2D" style={{ minWidth: 0 }}>
      {showCaptureButton && (
        <button type="button" disabled={capturing} onClick={capture}>
          {capturing ? "Preparando PNG…" : "Capturar mapa"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <div style={{ overflowX: "auto" }}>
        <OdontogramShell language="es" numberingSystem="FDI" darkMode={darkMode} />
      </div>
    </section>
  );
}
