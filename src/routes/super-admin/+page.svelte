<script lang="ts">
  import { KeyRound, ShieldCheck } from 'lucide-svelte';
  let { data } = $props();
  let resetPasswords = $state<Record<string, string>>({});
  let errors = $state<Record<string, string>>({});
  let busy = $state<string | null>(null);

  async function resetAdmin(id: string, name: string) {
    if (!confirm(`Reset ${name}'s password? Their current sessions will end and they must choose a new password at next sign-in.`)) return;
    busy = id;
    errors[id] = '';
    resetPasswords[id] = '';
    try {
      const response = await fetch(`/api/super-admin/library-admins/${encodeURIComponent(id)}/reset-password`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not reset password.');
      resetPasswords[id] = result.temporaryPassword;
    } catch (cause) {
      errors[id] = cause instanceof Error ? cause.message : 'Could not reset password.';
    } finally {
      busy = null;
    }
  }
</script>

<svelte:head><title>Super Admin · KitabSetu</title></svelte:head>
<main class="mx-auto max-w-5xl px-5 py-12 md:px-8">
  <p class="text-sm font-bold text-emerald-700">Super Admin</p>
  <h1 class="mt-2 text-4xl font-black text-forest-950">Welcome, {data.user.name}</h1>
  <p class="mt-3 text-slate-600">Library admin access is managed here. Existing passwords stay private; a reset creates a one-time temporary password.</p>
  <section class="mt-8 rounded-3xl border border-emerald-950/10 bg-white p-6">
    <div class="flex items-center gap-3"><ShieldCheck class="text-emerald-700" size={22} /><h2 class="font-extrabold text-forest-950">Library admins</h2></div>
    <div class="mt-5 grid gap-3">
      {#each data.admins as admin}
        <article class="rounded-2xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-start justify-between gap-4"><div><h3 class="font-bold text-forest-950">{admin.name}</h3><p class="text-sm text-slate-600">{admin.libraryName || 'Library not linked'} · {admin.mobile || 'Mobile number not set'} · {admin.active ? 'Active' : 'Inactive'}</p></div><button onclick={() => resetAdmin(admin.id, admin.name)} disabled={busy === admin.id} class="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold disabled:opacity-60"><KeyRound size={16} />{busy === admin.id ? 'Resetting…' : 'Reset password'}</button></div>
          {#if resetPasswords[admin.id]}<p role="status" class="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950"><b>Temporary password (shown once):</b> <code class="select-all">{resetPasswords[admin.id]}</code><br />Share it securely with the admin. Their old sessions are invalidated, and they must change it after signing in.</p>{/if}
          {#if errors[admin.id]}<p role="alert" class="mt-3 text-sm text-red-700">{errors[admin.id]}</p>{/if}
        </article>
      {:else}<p class="text-sm text-slate-500">No library admins found.</p>{/each}
    </div>
  </section>
</main>
