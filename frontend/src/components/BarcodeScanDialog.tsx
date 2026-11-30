import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Alert,
  TextField,
} from '@mui/material';

const SCANNER_ELEMENT_ID = 'barcode-scanner-view';

interface Props {
  open: boolean;
  onClose: () => void;
  ingredientName: string;
  busy?: boolean;
  error?: string | null;
  onDetected: (barcode: string) => void;
}

export default function BarcodeScanDialog({ open, onClose, ingredientName, busy, error: lookupError, onDetected }: Props) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  // The scanner callback is created once; always call the latest handler.
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const detectedRef = useRef(false);
  const closedRef = useRef(false);

  const stopScanner = useCallback(() => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    scanner
      .stop()
      .then(() => scanner.clear())
      .catch(() => {
        /* scanner may already be stopped */
      });
  }, []);

  // The parent unmounts this dialog without running the exit transition, so the
  // camera must be released here; otherwise it keeps scanning and re-reporting
  // the same barcode.
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      stopScanner();
    };
  }, [stopScanner]);

  // A failed lookup re-arms the scanner for another attempt.
  useEffect(() => {
    if (lookupError) detectedRef.current = false;
  }, [lookupError]);

  // Started once the Dialog's enter transition has finished, so the
  // #barcode-scanner-view element is guaranteed to exist in the DOM
  // (html5-qrcode looks it up synchronously by id and throws otherwise).
  const handleEntered = useCallback(() => {
    setError(null);
    const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, {
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
      ],
      verbose: false,
    });
    scannerRef.current = scanner;

    detectedRef.current = false;
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 260, height: 160 } },
        (decodedText) => {
          if (detectedRef.current) return;
          detectedRef.current = true;
          onDetectedRef.current(decodedText);
        },
        () => {
          // per-frame decode failures are expected while searching; ignore
        }
      )
      .then(() => {
        if (closedRef.current) stopScanner();
      })
      .catch((err) => {
        if (!window.isSecureContext) {
          setError(
            'Kamera-Zugriff erfordert eine sichere Verbindung (HTTPS). Bitte die App über https:// aufrufen.'
          );
        } else {
          setError('Kamera konnte nicht gestartet werden. Bitte Berechtigung prüfen.');
        }
        console.error('Failed to start barcode scanner', err);
      });
  }, [stopScanner]);

  const handleExited = useCallback(() => {
    stopScanner();
  }, [stopScanner]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      slotProps={{ transition: { onEntered: handleEntered, onExited: handleExited } }}
    >
      <DialogTitle>Barcode für „{ingredientName}“ scannen</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {lookupError && <Alert severity="warning" sx={{ mb: 2 }}>{lookupError}</Alert>}
        <Box id={SCANNER_ELEMENT_ID} sx={{ width: '100%', minHeight: 240 }} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          „{ingredientName}“ wurde zum ersten Mal genannt. Barcode des Produkts in den Rahmen
          halten – die Zuordnung wird gespeichert.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
          <TextField
            size="small"
            label="Barcode manuell"
            value={manual}
            onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))}
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            fullWidth
          />
          <Button
            variant="outlined"
            disabled={busy || manual.length < 6}
            onClick={() => onDetectedRef.current(manual)}
          >
            OK
          </Button>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
      </DialogActions>
    </Dialog>
  );
}
