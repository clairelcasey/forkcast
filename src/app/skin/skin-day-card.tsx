import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SkinDayEntry } from "@/lib/skin/days";

/** The day's skin log entries on the home screen; hidden on days without. */
export function SkinDayCard({ entries }: { entries: SkinDayEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Skin</CardTitle>
        <Link
          href="/skin"
          className="-my-2 flex h-11 items-center text-sm text-muted-foreground hover:underline"
        >
          Skin log ›
        </Link>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-1 text-sm">
          {entries.map((e) => (
            <li key={e.id}>{e.text}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
