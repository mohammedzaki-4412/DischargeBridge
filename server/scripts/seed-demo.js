import 'dotenv/config';
import { isSupabaseConfigured, supabaseAdmin } from '../src/config/supabase.js';
import { isSchemaMissingError } from '../src/utils/validation.js';

const DEMO_ACCOUNTS = [
  {
    email: process.env.DEMO_PATIENT_EMAIL || 'ravi@example.test',
    displayName: 'Ravi Kumar',
    role: 'patient',
  },
  {
    email: process.env.DEMO_CLINICIAN_EMAIL || 'clinician@hospital.test',
    displayName: 'Dr. Priya Nair',
    role: 'clinician',
  },
  {
    email: process.env.DEMO_COORDINATOR_EMAIL || 'coordinator@hospital.test',
    displayName: 'Ananya Verma (Coordinator)',
    role: 'coordinator',
  },
];

async function ensureUser(account) {
  const password = process.env.DEMO_PASSWORD || account.email;

  const { data: usersPage, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 500,
  });
  if (listErr) throw listErr;

  let user = usersPage.users.find(
    (u) => u.email?.toLowerCase() === account.email.toLowerCase()
  );

  if (!user) {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: { display_name: account.displayName },
      app_metadata: { role: account.role },
    });
    if (error) throw error;
    user = data.user;
    console.log(`Created ${account.role} account: ${account.email} (password = email)`);
  } else {
    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      app_metadata: { role: account.role },
      user_metadata: { display_name: account.displayName },
    });
    if (updateErr) throw updateErr;
    console.log(`Updated ${account.role} account: ${account.email} (password = email)`);
  }

  const { error: profileErr } = await supabaseAdmin.from('profiles').upsert(
    {
      id: user.id,
      display_name: account.displayName,
      role: account.role,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (profileErr) {
    if (isSchemaMissingError(profileErr)) {
      const { error: legacyErr } = await supabaseAdmin.from('profiles').upsert(
        {
          id: user.id,
          display_name: account.displayName,
        },
        { onConflict: 'id' }
      );
      if (legacyErr) throw legacyErr;
      console.warn(
        `  Note: profiles.role column missing in Supabase (run supabase/schema.sql); role "${account.role}" is stored on auth app_metadata.`
      );
    } else {
      throw profileErr;
    }
  }
}

async function main() {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    console.error('Supabase credentials missing in server/.env');
    process.exit(1);
  }

  for (const account of DEMO_ACCOUNTS) {
    await ensureUser(account);
  }

  console.log('\nSynthetic demo accounts ready (each account uses password = email).');
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
