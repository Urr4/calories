import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ollamaConfigApi, ollamaStatusApi } from '../api/client';
import type { OllamaConfig } from '../api/client';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

type Form = Omit<OllamaConfig, 'tokenSet'>;

export default function OllamaConfigDialog({ open, onClose, onSaved }: Props) {
  const [cfg, setCfg] = useState<Form>({ url: '', mac: '', broadcast: '', launcherUrl: '' });
  const [tokenSet, setTokenSet] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [stopMsg, setStopMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStopMsg(null);
    setToken('');
    ollamaConfigApi.get().then(({ tokenSet: set, ...rest }) => {
      setCfg(rest);
      setTokenSet(set);
    });
  }, [open]);

  const save = async () => {
    try {
      await ollamaConfigApi.save({
        url: cfg.url.trim(),
        mac: cfg.mac.trim(),
        broadcast: cfg.broadcast.trim(),
        launcherUrl: cfg.launcherUrl.trim(),
        launcherToken: token,
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  const stop = async () => {
    setStopMsg(null);
    try {
      await ollamaStatusApi.stop();
      setStopMsg('Ollama wird beendet. Zum Neustart: Banner „Ollama starten“ oder neu eintragen.');
    } catch (err) {
      setStopMsg(errorMessage(err, 'Beenden fehlgeschlagen.'));
    }
  };

  const set = (patch: Partial<Form>) => setCfg({ ...cfg, ...patch });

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
            value={cfg.url}
            onChange={(e) => set({ url: e.target.value })}
            fullWidth
          />
          <Divider />
          <Typography variant="body2" color="text.secondary">
            PC bzw. Ollama aus der App starten (optional): Wake-on-LAN weckt den PC, der Start-Helfer auf dem PC startet Ollama.
          </Typography>
          <TextField
            label="MAC-Adresse des PCs (LAN-Karte)"
            placeholder="AA:BB:CC:DD:EE:FF"
            value={cfg.mac}
            onChange={(e) => set({ mac: e.target.value })}
            fullWidth
          />
          <TextField
            label="Broadcast-Adresse"
            placeholder="255.255.255.255"
            value={cfg.broadcast}
            onChange={(e) => set({ broadcast: e.target.value })}
            fullWidth
          />
          <TextField
            label="Start-Helfer URL"
            placeholder="http://stefans-pc:11435"
            value={cfg.launcherUrl}
            onChange={(e) => set({ launcherUrl: e.target.value })}
            fullWidth
          />
          <TextField
            label="Start-Helfer Token"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            helperText={tokenSet ? 'Ein Token ist gespeichert; leer lassen, um es zu behalten.' : 'Noch kein Token gespeichert.'}
            fullWidth
          />
          <Button color="warning" variant="outlined" onClick={stop} disabled={!tokenSet}>
            Ollama auf dem PC beenden
          </Button>
          {stopMsg && <Alert severity="info">{stopMsg}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save} disabled={!cfg.url.trim()}>
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}
