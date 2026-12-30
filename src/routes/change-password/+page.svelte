<script lang="ts">
  import { KeyRound } from 'lucide-svelte';
  let { form } = $props();
</script>

<svelte:head><title>Change temporary password · KitabSetu</title></svelte:head>
<main class="mx-auto max-w-xl px-5 py-14">
  <section class="rounded-3xl border border-emerald-950/10 bg-white p-7 shadow-lg">
    <KeyRound class="text-emerald-700" size={26} />
    <h1 class="mt-4 text-3xl font-black text-forest-950">Choose a new password</h1>
    <p class="mt-2 text-sm leading-6 text-slate-600">This temporary credential must be replaced before you continue.</p>
    {#if form?.error}<p role="alert" class="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{form.error}</p>{/if}
    <form method="POST" class="mt-5 grid gap-4">
      <label class="grid gap-2 text-sm font-bold">New password<input name="password" type="password" minlength="8" autocomplete="new-password" required class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <label class="grid gap-2 text-sm font-bold">Confirm password<input name="confirm" type="password" minlength="8" autocomplete="new-password" required class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <button class="rounded-xl bg-forest-900 px-5 py-3 font-bold text-white">Save new password</button>
    </form>
  </section>
</main>
