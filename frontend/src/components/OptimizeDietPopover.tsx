import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Link, Popover, Stack, TextField, Typography } from '@mui/material';
import { errorMessage, ollamaStatusApi, optimizeApi } from '../api/client';
import type { OllamaState } from '../api/client';
import type { DietAdvice } from '../types';

const STATE_TEXT: Record<Exclude<OllamaState, 'online'>, string> = {
  pc_off: 'Der PC ist ausgeschaltet oder nicht erreichbar.',
  ollama_stopped: 'Der PC läuft, aber Ollama ist nicht gestartet.',
  helper_missing: 'Der PC läuft, aber Ollama ist nicht erreichbar.',
};

interface Props {
  anchorEl: HTMLElement | null;
  kind: 'diet' | 'weight';
  from?: string;
  to?: string;
  onClose: () => void;
}

// Analyses the nutrition of the period with the LLM (data + web search) and
// lists recommendations. The optional prompt says why the user wants to optimize.
export default function OptimizeDietPopover({ anchorEl, kind, from = '', to = '', onClose }: Props) {
  const weight = kind === 'weight';
  const [state, setState] = useState<OllamaState | 'checking'>('checking');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advice, setAdvice] = useState<DietAdvice | null>(null);

  const check = useCallback(async () => {
    setState('checking');
    try {
      setState((await ollamaStatusApi.get()).state);
    } catch {
      setState('pc_off');
    }
  }, []);

  useEffect(() => {
    if (anchorEl) {
      setError(null);
      void check();
    }
  }, [anchorEl, check]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setAdvice(null);
    try {
      setAdvice(await optimizeApi.run(kind, from, to, prompt.trim()));
    } catch (err) {
      setError(errorMessage(err, 'Analyse fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      open={!!anchorEl}
      anchorEl={anchorEl}
      onClose={busy ? undefined : onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      slotProps={{ paper: { sx: { width: 'min(94vw, 560px)', maxHeight: '80vh', p: 2 } } }}
    >
      <Stack spacing={1.5}>
        <Typography variant="subtitle1">{weight ? 'Was war los?' : `Ernährung optimieren (${from} bis ${to})`}</Typography>
        {state === 'checking' ? (
          <Alert severity="info" icon={<CircularProgress size={18} />}>Prüfe, ob Ollama erreichbar ist …</Alert>
        ) : state === 'online' ? (
          <Alert severity="success">Ollama ist erreichbar.</Alert>
        ) : (
          <Alert severity="warning" action={<Button color="inherit" size="small" onClick={() => void check()}>Erneut prüfen</Button>}>
            {STATE_TEXT[state]} Starte Ollama über den Hinweis oben in der App.
          </Alert>
        )}
        <TextField
          size="small"
          multiline
          minRows={2}
          label={weight ? 'Frage (optional)' : 'Grund / Wunsch (optional)'}
          placeholder={weight ? 'z.B. Ich war jeden Tag unter den Kalorien, wieso ging mein Gewicht trotzdem hoch?' : 'z.B. Ich bin in letzter Zeit viel müde'}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={busy}
          slotProps={{ htmlInput: { maxLength: 500 } }}
        />
        <Button
          variant="contained"
          onClick={run}
          disabled={busy || state !== 'online'}
          startIcon={busy ? <CircularProgress size={18} color="inherit" /> : undefined}
        >
          {busy ? 'Analysiere (Daten, Websuche, Auswertung) …' : 'Analysieren'}
        </Button>
        {error && <Alert severity="error">{error}</Alert>}
        {advice && (
          <Box>
            {!advice.webUsed && <Alert severity="info" sx={{ mb: 1 }}>Die Websuche lieferte nichts; die Empfehlungen beruhen auf Allgemeinwissen.</Alert>}
            <Typography variant="body2" sx={{ mb: 1 }}>{advice.summary}</Typography>
            {advice.recommendations.map((r, i) => (
              <Box key={i} sx={{ mb: 1.5 }}>
                <Typography variant="subtitle2">{i + 1}. {r.title}</Typography>
                {r.problem && <Typography variant="body2" color="text.secondary">{r.problem}</Typography>}
                {r.replace && <Typography variant="body2">Ersetzen/reduzieren: <b>{r.replace}</b></Typography>}
                {!!r.alternatives?.length && (
                  <Typography variant="body2">Alternativen: {r.alternatives.join(' · ')}</Typography>
                )}
                {!!r.meals?.length && (
                  <Typography variant="body2">Mahlzeiten-Ideen: {r.meals.join(' · ')}</Typography>
                )}
                {r.advice && <Typography variant="body2">{r.advice}</Typography>}
                {r.sources.map((s) => (
                  <Typography key={s.url} variant="caption" display="block">
                    <Link href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</Link>
                  </Typography>
                ))}
              </Box>
            ))}
            <Typography variant="caption" color="text.secondary">
              Von einem Sprachmodell erstellt, keine ärztliche Beratung.
            </Typography>
          </Box>
        )}
      </Stack>
    </Popover>
  );
}
