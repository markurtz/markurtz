// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation } from "@tanstack/react-query";
import type { ChangeEvent } from "react";
import { answer, api, type Previewed } from "./api.ts";
import { lastName } from "./model.ts";

/** Hands the browser a file to save. */
/** How long a download's address lives after its click. */
const REVOKE_MS = 60_000;

const download = (name: string, text: string, type: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // Safari may still be reading it just after the click.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
};

/**
 * The folder as a sheet, one row per picture, to edit in a spreadsheet or text editor; and an
 * edited sheet back, previewed like any other write.
 */
export const SheetsPanel = (props: {
  readonly folder: string;
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const make = useMutation({
    mutationFn: (format: "csv" | "yaml") =>
      answer(api.sheets.$post({ json: { folder: props.folder, format } })).then((sheet) => ({
        format,
        sheet,
      })),
    onSuccess: ({ format, sheet }) =>
      download(
        `${lastName(props.folder)}.${format}`,
        sheet.text,
        format === "csv" ? "text/csv" : "application/yaml",
      ),
  });
  const apply = useMutation({
    mutationFn: async (file: File) =>
      answer(
        api.sheets.apply.$post({
          json: { folder: props.folder, name: file.name, text: await file.text() },
        }),
      ),
    onSuccess: props.onPreview,
  });
  const chosen = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.currentTarget.files?.[0];
    if (file) apply.mutate(file);
    e.currentTarget.value = "";
  };
  return (
    <details className="sheets">
      <summary>Sheets</summary>
      <p className="muted">Every picture here as a row: edit it, then apply it to review.</p>
      <div className="sheet-actions">
        <button
          type="button"
          className="btn btn--sm"
          disabled={make.isPending}
          onClick={() => make.mutate("csv")}
        >
          Download CSV
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={make.isPending}
          onClick={() => make.mutate("yaml")}
        >
          Download YAML
        </button>
      </div>
      <label className="btn btn--sm">
        Apply a sheet…
        <input
          type="file"
          accept=".csv,.yaml,.yml"
          className="visually-hidden"
          disabled={apply.isPending}
          onChange={chosen}
        />
      </label>
      {make.isPending && <p className="muted">Making the sheet…</p>}
      {(make.error ?? apply.error) && (
        <p className="problem">{(make.error ?? apply.error)?.message}</p>
      )}
    </details>
  );
};
