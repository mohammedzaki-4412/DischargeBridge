import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultPayloadPath = path.resolve(
  __dirname,
  '../../docs/samples/sample-discharge-event.json'
);

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (token === '--secret' && argv[i + 1]) args.secret = argv[++i];
    else if (token === '--file' && argv[i + 1]) args.file = argv[++i];
    else if (token === '--event-id' && argv[i + 1]) args.eventId = argv[++i];
    else if (token === '--email' && argv[i + 1]) args.email = argv[++i];
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetUrl =
    args.url ||
    process.env.DISCHARGEBRIDGE_WEBHOOK_URL ||
    `http://localhost:${process.env.PORT || 5000}/api/integrations/hospital/discharge`;
  const secret = args.secret || process.env.HOSPITAL_INTEGRATION_SECRET?.trim();

  if (!secret) {
    console.error(
      'Missing HOSPITAL_INTEGRATION_SECRET. Set it in server/.env or pass --secret <value>.'
    );
    process.exit(1);
  }

  const rawText = await fs.readFile(args.file || defaultPayloadPath, 'utf8');
  const payload = JSON.parse(rawText);

  if (args.eventId) payload.event_id = args.eventId;
  if (args.email) payload.patient.email = args.email;

  console.log(`Sending discharge event ${payload.event_id} to ${targetUrl}...`);

  const response = await fetch(targetUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hospital-secret': secret,
      'x-hospital-id': payload.hospital_id,
    },
    body: JSON.stringify(payload),
  });

  const body = await response.json().catch(() => null);
  console.log(`HTTP ${response.status}:`, JSON.stringify(body, null, 2));

  if (!response.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Failed to send test discharge event:', err.message);
  process.exit(1);
});
