import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ollamaConfigApi } from '../api/client';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export default function OllamaConfigDialog({ open, onClose, onSaved }: Props) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    ollamaConfigApi.get().then((c) => setUrl(c.url));
  }, [open]);

  const save = async () => {
    try {
      await ollamaConfigApi.save({ url: url.trim() });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Ollama</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Adresse des Ollama-Servers, der Mahlzeiten in Zutaten zerlegt (Standard-Port 11434).
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="URL"
            placeholder="http://stefans-pc:11434"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save} disabled={!url.trim()}>
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}
