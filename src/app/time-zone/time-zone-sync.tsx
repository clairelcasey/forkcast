"use client";

import { useEffect } from "react";
import { syncDeviceTimeZone } from "./actions";

/**
 * Keeps the profile's time zone on the phone's (issue: dinners filed under
 * the next day). Renders nothing; the server checks the profile still
 * follows the phone.
 */
export function TimeZoneSync({
  timeZone,
  follow,
}: {
  timeZone: string;
  follow: boolean;
}) {
  useEffect(() => {
    if (!follow) return;
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (device && device !== timeZone) void syncDeviceTimeZone(device);
  }, [timeZone, follow]);
  return null;
}
