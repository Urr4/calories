import { useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, TextField, Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import type { Ingredient, PlateEstimate, PlateFeedbackRow } from '../types';

export interface ReviewedRow {
  name: string;
  quantityG: number;
}

interface Row {
  origName?: string;
  rawG?: number;
  adjusted?: boolean;
  given?: boolean;
  name: string;
  quantity: string;
}

interface Props {
  estimate: PlateEstimate;
  known: Ingredient[];
  busy: boolean;
  initialHint?: string;
  // Estimates the same photo again with a new description; rejects with an error message on failure.
  onReestimate: (hint: string) => Promise<void>;
  onConfirm: (rows: ReviewedRow[], feedback: PlateFeedbackRow[]) => void;
  onClose: () => void;
}

const num = (s: string) => Number(s.replace(',', '.'));

// Recognized plate components as an editable list: rename, change grams, remove
// wrong ones, add missing ones. The differences to the estimate are reported
// back so later estimates get more accurate.
export default function PlateReviewDialog({ estimate, known, busy, initialHint = '', onReestimate, onConfirm, onClose }: Props) {
  const [rows, setRows] = useState<Row[]>(
    estimate.items.map((i) => ({
      origName: i.name, rawG: i.rawG, adjusted: i.adjusted, given: i.given, name: i.name, quantity: String(i.quantityG),
    }))
  );
  const [removed, setRemoved] = useState<Row[]>([]);
  const [hint, setHint] = useState(initialHint);
  const [reBusy, setReBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reestimate = async () => {
    setReBusy(true);
    setError(null);
    try {
      await onReestimate(hint.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Neu schätzen fehlgeschlagen.');
      setReBusy(false);
    }
  };

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => {
    if (rows[i].origName) setRemoved([...removed, rows[i]]);
    setRows(rows.filter((_, j) => j !== i));
  };

  const valid = rows.length > 0 && rows.every((r) => r.name.trim() !== '' && num(r.quantity) > 0);

  const confirm = () => {
    const feedback: PlateFeedbackRow[] = [
      ...rows.map((r) => ({
        origName: r.origName, rawG: r.rawG, given: r.given, name: r.name.trim(), quantityG: num(r.quantity),
      })),
      ...removed.map((r) => ({ origName: r.origName, rawG: r.rawG, given: r.given, name: r.name, quantityG: 0, removed: true })),
    ];
    onConfirm(rows.map((r) => ({ name: r.name.trim(), quantityG: num(r.quantity) })), feedback);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Erkannt auf dem Teller</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Mengen sind Schätzungen. Korrigiere Namen und Gramm, entferne Falsches oder ergänze Fehlendes; daraus lernt
          die nächste Schätzung.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {rows.length === 0 && <Alert severity="info" sx={{ mb: 2 }}>Nichts erkannt – füge Zutaten manuell hinzu.</Alert>}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 0.5 }}>
          {rows.map((r, i) => (
            <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <Autocomplete
                freeSolo
                fullWidth
                size="small"
                options={known.map((k) => k.name)}
                inputValue={r.name}
                onInputChange={(_, v) => setRow(i, { name: v })}
                renderInput={(params) => <TextField {...params} label="Zutat / Gericht" />}
              />
              <TextField
                size="small"
                label="Menge (g)"
                value={r.quantity}
                onChange={(e) => setRow(i, { quantity: e.target.value })}
                helperText={r.adjusted ? 'angepasst' : undefined}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                sx={{ width: 120, flexShrink: 0 }}
              />
              <IconButton aria-label="Zeile entfernen" onClick={() => remove(i)}>
                <DeleteIcon />
              </IconButton>
            </Box>
          ))}
        </Box>
        <Button sx={{ mt: 1 }} onClick={() => setRows([...rows, { name: '', quantity: '' }])}>
          Zutat hinzufügen
        </Button>
        <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <TextField
            size="small"
            multiline
            label="Beschreibung (optional)"
            placeholder="z.B. Schnitzel 200 g, Kartoffelpüree, Möhren und Soße"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            helperText="Was ist zu sehen? Mengen kannst du angeben, musst du aber nicht."
            disabled={busy || reBusy}
          />
          <Button
            variant="outlined"
            onClick={reestimate}
            disabled={busy || reBusy}
            startIcon={reBusy ? <CircularProgress size={16} /> : undefined}
          >
            {reBusy ? 'Wird neu geschätzt …' : 'Foto neu schätzen (Änderungen oben gehen verloren)'}
          </Button>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy || reBusy}>Abbrechen</Button>
        <Button variant="contained" onClick={confirm} disabled={busy || reBusy || !valid}>Eintragen</Button>
      </DialogActions>
    </Dialog>
  );
}
