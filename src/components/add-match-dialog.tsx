"use client";
import { Button, ErrorMessage, Input, Modal } from "./ui";

export function AddMatchDialog({
  open,
  url,
  busy,
  error,
  onUrl,
  onClose,
  onSubmit,
}: {
  open: boolean;
  url: string;
  busy: boolean;
  error: string;
  onUrl: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Добавить матч"
      description="Вставьте ссылку на матч или рынок Polymarket."
    >
      <form
        className="add-match-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <label className="field">
          <span>Ссылка Polymarket</span>
          <Input
            aria-label="Ссылка на рынок Polymarket"
            value={url}
            onChange={(event) => onUrl(event.target.value)}
            required
            placeholder="https://polymarket.com/…"
            autoFocus
            disabled={busy}
          />
        </label>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-actions">
          <Button disabled={busy} onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Загружаем…" : "Открыть рынок"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
