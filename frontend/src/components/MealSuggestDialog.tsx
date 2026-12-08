import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell,
  TableRow, Typography,
} from '@mui/material';
import { errorMessage, mealsApi, suggestApi } from '../api/client';
import type { Meal, MealSuggestion, Nutrients } from '../types';
import { nutrientLine } from '../nutrients';

const LABEL: Record<keyof Nutrients, string> = {
  calories: 'Kalorien', proteinG: 'Eiweiß', carbsG: 'Kohlenhydrate', fatG: 'Fett', saltG: 'Salz',
};

interface Props {
  open: boolean;
  date: string;
  onClose: () => void;
  onSaved: (meal: Meal) => void;
}

// Suggests a meal from the already scanned ingredients that moves today's intake
// towards the ideal values; nutrients already over the ideal are kept low.
export default function MealSuggestDialog({ open, date, onClose, onSaved }: Props) {
  const [suggestion, setSuggestion] = useState<MealSuggestion | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (exclude: string[]) => {
    setBusy(true);
    setError(null);
    try {
      setSuggestion(await suggestApi.meal(date, exclude));
      setExcluded(exclude);
    } catch (err) {
      setError(errorMessage(err, 'Vorschlag fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  }, [date]);

  useEffect(() => {
    if (open) {
      setSuggestion(null);
      void load([]);
    }
  }, [open, load]);

  const save = async () => {
    if (!suggestion?.items.length) return;
    setBusy(true);
    try {
      const meal = await mealsApi.create({
        date,
        text: suggestion.items.map((i) => `${i.quantityG} g ${i.name}`).join(', '),
        items: suggestion.items.map((i) => ({ ingredientId: i.ingredientId, quantityG: i.quantityG })),
      });
      onSaved(meal);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Eintragen fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  };

  const empty = suggestion && !suggestion.items.length;
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Mahlzeit vorschlagen</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        {busy && !suggestion && <CircularProgress size={24} />}
        {suggestion && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Bisher heute: {nutrientLine(suggestion.consumed)}
            </Typography>
            {suggestion.over.length > 0 && (
              <Alert severity="info" sx={{ mb: 1 }}>
                Schon erreicht oder überschritten: {suggestion.over.map((f) => LABEL[f]).join(', ')}. Der Vorschlag enthält davon möglichst wenig.
              </Alert>
            )}
            {empty ? (
              <Alert severity="success">
                {excluded.length ? 'Keine weitere passende Kombination aus deinen Zutaten.' : 'Alle Nährwerte sind für heute erreicht.'}
              </Alert>
            ) : (
              <>
                <Table size="small">
                  <TableBody>
                    {suggestion.items.map((i) => (
                      <TableRow key={i.ingredientId}>
                        <TableCell sx={{ pl: 0 }}>{i.name}</TableCell>
                        <TableCell align="right" sx={{ pr: 0 }}>{i.quantityG} g</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Typography variant="body2" sx={{ mt: 1 }}>Die Mahlzeit: {nutrientLine(suggestion.total)}</Typography>
                <Typography variant="body2" color="text.secondary">Danach heute: {nutrientLine(suggestion.after)}</Typography>
              </>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Schließen</Button>
        <Button onClick={() => suggestion && load([...excluded, ...suggestion.items.map((i) => i.ingredientId)])}
          disabled={busy || !suggestion?.items.length}>
          Anderer Vorschlag
        </Button>
        <Button variant="contained" onClick={save} disabled={busy || !suggestion?.items.length}>
          Eintragen
        </Button>
      </DialogActions>
    </Dialog>
  );
}
