import { useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, TextField, Typography,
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
  name: string;
  quantity: string;
}

interface Props {
  estimate: PlateEstimate;
  known: Ingredient[];
  busy: boolean;
  onConfirm: (rows: ReviewedRow[], feedback: PlateFeedbackRow[]) => void;
  onClose: () => void;
}

const num = (s: string) => Number(s.replace(',', '.'));

// Recognized plate components as an editable list: rename, change grams, remove
// wrong ones, add missing ones. The differences to the estimate are reported
// back so later estimates get more accurate.
export default function PlateReviewDialog({ estimate, known, busy, onConfirm, onClose }: Props) {
  const [rows, setRows] = useState<Row[]>(
    estimate.items.map((i) => ({
      origName: i.name, rawG: i.rawG, adjusted: i.adjusted, name: i.name, quantity: String(i.quantityG),
    }))
  );
  const [removed, setRemoved] = useState<Row[]>([]);

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => {
    if (rows[i].origName) setRemoved([...removed, rows[i]]);
    setRows(rows.filter((_, j) => j !== i));
  };

  const valid = rows.length > 0 && rows.every((r) => r.name.trim() !== '' && num(r.quantity) > 0);

  const confirm = () => {
    const feedback: PlateFeedbackRow[] = [
      ...rows.map((r) => ({
        origName: r.origName, rawG: r.rawG, name: r.name.trim(), quantityG: num(r.quantity),
      })),
      ...removed.map((r) => ({ origName: r.origName, rawG: r.rawG, name: r.name, quantityG: 0, removed: true })),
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
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
        <Button variant="contained" onClick={confirm} disabled={busy || !valid}>Eintragen</Button>
      </DialogActions>
    </Dialog>
  );
}
