import { fileURLToPath } from 'node:url';
import { isAccountLogin, openAccountStore } from './account-store.mjs';

const [action, target, ...rest] = process.argv.slice(2);
const publication = (action === 'publish' || action === 'unpublish') && isAccountLogin(target);
const demoPayout = action === 'demo-payout' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(target);
if ((!publication && !demoPayout) || rest.length) {
  console.error('Команды оператора');
  console.error('  node operator.mjs publish|unpublish <логин>');
  console.error('  node operator.mjs demo-payout <ID записи>');
  process.exitCode = 1;
} else {
  let store;
  try {
    const root = fileURLToPath(new URL('.', import.meta.url));
    store = await openAccountStore(root, process.env.DATA_DIR, { existingOnly: true });
    if (demoPayout) {
      const { changed, amountRub } = await store.consultations.markDemoPayout(target);
      const status = changed ? 'Тестовая выплата отмечена' : 'Тестовая выплата уже отмечена';
      console.log(`Деморежим. ${status} · ${amountRub} ₽.`);
    } else {
      await store.setPublication(target, action === 'publish');
      console.log(action === 'publish' ? 'Анкета опубликована.' : 'Анкета снята с публикации.');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await store?.close();
  }
}
