import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress } from '@mui/material';
import { errorMessage, ollamaStatusApi } from '../api/client';
import type { OllamaStatus } from '../api/client';

const POLL_MS = 5000;
const WAIT_LIMIT_MS = 180000;

interface Props {
  // Changes when the config was saved, so the status is re-read.
  refreshKey: number;
}

// Shows when Ollama is not reachable: PC off -> "PC starten" (Wake-on-LAN),
// PC on but Ollama stopped -> "Ollama starten". After a start it polls until
// Ollama answers.
export default function OllamaStatusBanner({ refreshKey }: Props) {
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [waiting, setWaiting] = useState<'pc' | 'ollama' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waitingSince = useRef(0);

  const check = useCallback(async () => {
    try {
      setStatus(await ollamaStatusApi.get());
    } catch {
      /* backend itself unreachable: nothing to say about Ollama */
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check, refreshKey]);

  // Ollama can stop while the app is open, so re-read the status regularly.
  useEffect(() => {
    const timer = setInterval(() => void check(), 20000);
    return () => clearInterval(timer);
  }, [check]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      await check();
      if (Date.now() - waitingSince.current > WAIT_LIMIT_MS) {
        setWaiting(null);
        setError('Der PC bzw. Ollama ist nach 3 Minuten noch nicht erreichbar.');
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, check]);

  useEffect(() => {
    if (status?.state === 'online') setWaiting(null);
    // The PC is up now; Ollama is started by the helper (autostart) or by hand.
    else if (status?.state === 'ollama_stopped' && waiting === 'pc') setWaiting('ollama');
  }, [status, waiting]);

  const start = async (kind: 'pc' | 'ollama') => {
    setError(null);
    try {
      await (kind === 'pc' ? ollamaStatusApi.wake() : ollamaStatusApi.start());
      waitingSince.current = Date.now();
      setWaiting(kind);
    } catch (err) {
      setError(errorMessage(err, 'Starten fehlgeschlagen.'));
    }
  };

  if (!status || status.state === 'online') return null;

  if (waiting) {
    return (
      <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ m: 2 }}>
        {waiting === 'pc' ? 'PC startet … (das dauert 1–2 Minuten)' : 'Ollama startet …'}
      </Alert>
    );
  }

  const pcOff = status.state === 'pc_off';
  const details = status.details?.join(' · ');
  const canStart = pcOff ? status.wakeConfigured : status.launcherConfigured;
  return (
    <Alert
      severity="warning"
      sx={{ m: 2 }}
      action={
        status.state === 'helper_missing' ? (
          <Button color="inherit" size="small" onClick={() => void check()}>
            Erneut prüfen
          </Button>
        ) : (
          <Button color="inherit" size="small" disabled={!canStart} onClick={() => start(pcOff ? 'pc' : 'ollama')}>
            {pcOff ? 'PC starten' : 'Ollama starten'}
          </Button>
        )
      }
    >
      {pcOff
        ? 'Der PC ist ausgeschaltet oder nicht erreichbar.'
        : status.state === 'helper_missing'
          ? 'Der PC läuft, aber weder Ollama noch der Start-Helfer sind erreichbar (Helfer nicht gestartet, Firewall oder Ollama nur auf localhost).'
          : 'Der PC läuft, aber Ollama ist nicht gestartet.'}
      {details && (
        <>
          <br />
          <small>{details}</small>
        </>
      )}
      {!canStart && status.state !== 'helper_missing' && ' Zum Starten MAC-Adresse bzw. Start-Helfer-Token unter Einstellungen → Ollama eintragen.'}
      {error && (
        <>
          <br />
          {error}
        </>
      )}
    </Alert>
  );
}
