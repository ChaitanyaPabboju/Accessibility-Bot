import React, { useState, useEffect } from "react";
import Tesseract from "tesseract.js";
import "./ImageToText.css";

/* ===== PDF.js (legacy build so the worker works nicely in CRA/Webpack) ===== */
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";

// Point the worker to the local file inside node_modules (no CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.js",
  import.meta.url
).toString();
/* ========================================================================= */

const MAX_MB = 20;
const MAX_BYTES = MAX_MB * 1024 * 1024;

const ImageToText = () => {
  const [image, setImage] = useState(null); // preview for images only
  const [text, setText] = useState("");
  const [progress, setProgress] = useState(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(Date.now());

  // Clean up object URL when image changes/unmounts
  useEffect(() => {
    return () => {
      if (image) URL.revokeObjectURL(image);
    };
  }, [image]);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // size cap
    if (file.size > MAX_BYTES) {
      alert(`File too large! Max allowed is ${MAX_MB} MB.`);
      setFileInputKey(Date.now());
      return;
    }

    const mime = (file.type || "").toLowerCase();
    const name = (file.name || "").toLowerCase();
    const isPdf =
      mime === "application/pdf" || (!mime.startsWith("image/") && /\.pdf$/i.test(name));
    const isImage =
      mime.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(name);

    if (isPdf) {
      setImage(null); // no preview for PDF
      await extractTextFromPdf(file);
      return;
    }

    if (!isImage) {
      alert("Please choose an image or a PDF.");
      setFileInputKey(Date.now());
      return;
    }

    const url = URL.createObjectURL(file);
    if (image) URL.revokeObjectURL(image);
    setImage(url);
    await extractTextFromImage(file);
  };

  const extractTextFromImage = async (file) => {
    setIsExtracting(true);
    setText("");
    setProgress(0);

    try {
      const { data } = await Tesseract.recognize(file, "eng", {
        logger: (m) => {
          if (m.status === "recognizing text") {
            setProgress(Math.round(m.progress * 100));
          }
        },
      });
      setText(data.text || "(No text detected)");
    } catch (err) {
      console.error(err);
      setText("Sorry, we couldn't extract text from this image.");
    } finally {
      setIsExtracting(false);
    }
  };

  // PDF → render each page → OCR → combine text
  const extractTextFromPdf = async (file) => {
    setIsExtracting(true);
    setText("");
    setProgress(0);

    try {
      const buffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      const totalPages = pdf.numPages;
      let combined = "";

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        // baseline progress at start of the page
        const pageBase = Math.floor(((pageNum - 1) / totalPages) * 100);
        setProgress(pageBase);

        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.0 }); // lower to 1.5 if perf is slow
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        // render to canvas
        await page.render({ canvasContext: ctx, viewport }).promise;

        // OCR the canvas; update overall progress
        const { data } = await Tesseract.recognize(canvas, "eng", {
          logger: (m) => {
            if (m.status === "recognizing text") {
              const within = m.progress; // 0..1 on this page
              const overall = Math.min(
                100,
                Math.round(((pageNum - 1 + within) / totalPages) * 100)
              );
              setProgress(overall);
            }
          },
        });

        combined += (data.text || "") + "\n";

        // free canvas memory
        canvas.width = 0;
        canvas.height = 0;
      }

      setText(combined.trim() || "(No text detected)");
      setProgress(100);
    } catch (err) {
      console.error(err);
      setText("Sorry, we couldn't extract text from this PDF.");
    } finally {
      setIsExtracting(false);
    }
  };

  const handleCancel = () => {
    if (image) URL.revokeObjectURL(image);
    setImage(null);
    setText("");
    setProgress(0);
    setFileInputKey(Date.now());
  };

  return (
    <div className="image-to-text-container">
      <header className="page-header">
        <h1 className="page-title">Image / PDF to Text</h1>
        <div className="page-actions"></div>
      </header>

      <main>
        <div className="content">
          <input
            key={fileInputKey}
            type="file"
            accept="image/*,application/pdf"
            onChange={handleImageUpload}
            disabled={isExtracting}
            aria-label={`Upload an image or PDF (max ${MAX_MB} MB) to extract text`}
          />

          {image && (
            <div className="image-preview">
              <img src={image} alt="Uploaded" className="uploaded-image" />
              <button className="cancel-button" onClick={handleCancel} aria-label="Retry another file">
                Retry another file
              </button>
            </div>
          )}

          {isExtracting && (
            <div className="progress" role="status" aria-live="polite">
              <p>Extracting... {progress}%</p>
            </div>
          )}

          <div className="extracted-text">
            <h2>Extracted Text:</h2>
            <p>{text || "Text will appear here after extraction."}</p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default ImageToText;
