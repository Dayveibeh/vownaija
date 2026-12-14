"use client";
import { useEffect } from "react";
import type { ActivitySection } from "@/lib/workspace-activity";

export function WorkspaceActivityRead({
  section,
  through,
  id,
}: {
  section: ActivitySection;
  through: string;
  id?: string;
}) {
  useEffect(() => {
    let active = true;
    void fetch("/api/workspace/activity", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, through, id }),
    })
      .then((response) => {
        if (response.ok && active)
          window.dispatchEvent(new Event("smitten:activity-changed"));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [section, through, id]);
  return null;
}
