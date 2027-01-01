"use client";

import { useMemo } from "react";
import type { JournalEntry, PlaybookSetup } from "@/lib/types";
import { setupRules, setupStage } from "@/lib/types";
import { setupStats } from "@/lib/setup-stats";
import { computeEdgeScore } from "@/lib/edge-score";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { PencilIcon, TrashIcon } from "@/components/ui/icons";
import { SetupBody } from "./setup-sheet";
import type { SetupInfo } from "./lab-model";
import "./lab.css";

/**
 * SetupDetail — the shared "open the folder" view for a playbook setup
 * used by the Journal setup browser. Delegates directly to Lab's SetupBody
 * so rule, missed-trade, and chart-example edits never drift between Journal and Lab.
 */
export function SetupDetail({
  setup,
  trades,
  onClose,
  onEdit,
  onDelete,
}: {
  setup: PlaybookSetup;
  trades: JournalEntry[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const info = useMemo<SetupInfo>(
    () => ({
      setup,
      stage: setupStage(setup),
      rules: setupRules(setup),
      trades,
      stats: setupStats(trades),
      edgeScore: computeEdgeScore(trades),
    }),
    [setup, trades],
  );

  return (
    <Modal open onClose={onClose} size="md" label={`Setup: ${setup.name}`} title={setup.name}>
      <div className="pt-2">
        <SetupBody info={info} onEdit={onEdit} />
        <div className="flex justify-end gap-2.5 border-t border-line px-6 py-4">
          <Button
            variant="subtle"
            size="sm"
            onClick={onDelete}
            className="!text-loss hover:!border-loss/40"
          >
            <TrashIcon className="h-3.5 w-3.5" />
            Delete setup
          </Button>
          <Button variant="gold" size="sm" onClick={onEdit}>
            <PencilIcon className="h-3.5 w-3.5" />
            Edit setup
          </Button>
        </div>
      </div>
    </Modal>
  );
}
