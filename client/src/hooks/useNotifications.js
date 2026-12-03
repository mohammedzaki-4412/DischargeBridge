import { useCallback, useEffect, useRef, useState } from 'react';

function getInitialPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

/**
 * Optional browser notification helper.
 * In-app reminders remain the reliable baseline; browser notifications are strictly
 * opt-in while the app is open and never break when unsupported or denied.
 */
export function useNotifications(reminders = []) {
  const [permission, setPermission] = useState(getInitialPermission);
  const notifiedIdsRef = useRef(new Set());

  const supported = permission !== 'unsupported';

  const requestPermission = useCallback(async () => {
    if (!supported) return 'unsupported';
    if (Notification.permission === 'denied') {
      setPermission('denied');
      return 'denied';
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result;
    } catch {
      return permission;
    }
  }, [permission, supported]);

  const sendNotification = useCallback(
    (title, body) => {
      if (!supported || permission !== 'granted') return false;
      try {
        new Notification(title, {
          body,
          tag: `dischargebridge-${title}`,
        });
        return true;
      } catch {
        return false;
      }
    },
    [permission, supported]
  );

  // Check due pending reminders while app tab is open.
  useEffect(() => {
    function checkDue() {
      if (!Array.isArray(reminders) || reminders.length === 0) return;
      const now = Date.now();
      for (const rem of reminders) {
        if (rem.status !== 'pending' || notifiedIdsRef.current.has(rem.reminderId)) {
          continue;
        }
        const dueMs = new Date(rem.dueAt).getTime();
        if (!Number.isNaN(dueMs) && dueMs <= now) {
          notifiedIdsRef.current.add(rem.reminderId);
          sendNotification(
            'DischargeBridge Reminder',
            `${rem.title}${rem.scheduleLabel ? ` (${rem.scheduleLabel})` : ''}`
          );
        }
      }
    }

    checkDue();
    const timer = setInterval(checkDue, 30000);
    return () => clearInterval(timer);
  }, [reminders, sendNotification]);

  const dueReminders = reminders.filter((rem) => {
    if (rem.status !== 'pending') return false;
    const dueMs = new Date(rem.dueAt).getTime();
    return !Number.isNaN(dueMs) && dueMs <= Date.now();
  });

  return {
    supported,
    permission,
    requestPermission,
    sendNotification,
    dueReminders,
  };
}
