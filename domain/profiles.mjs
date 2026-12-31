export const rolesWithProfile = ['psychologist', 'supervisor'];
const roleProfileFields = {
  psychologist: ['requests', 'additionalTraining', 'consultationPrice'],
  supervisor: ['supervisionTraining', 'individualPrice', 'groupPrice']
};
const commonProfileFields = ['displayName', 'education', 'experience', 'methods'];

export function privateProfile(row, role) {
  if (!row || row.displayName === null) return null;
  const fields = [...commonProfileFields, ...(roleProfileFields[role] ?? [])];
  return Object.fromEntries(fields.filter((field) => row[field] !== null).map((field) => [field, row[field]]));
}

export function completeProfile(role, profile, educationUploaded) {
  if (!profile || !commonProfileFields.every((field) => profile[field])) return false;
  if (role === 'psychologist') return Boolean(educationUploaded && profile.requests && profile.consultationPrice);
  return role === 'supervisor' && Boolean(profile.supervisionTraining && profile.individualPrice && profile.groupPrice);
}


export function moderationDecision(role, current, action) {
  if (action === 'unblock') {
    return current.status === 'blocked'
      ? { clearBlock: true }
      : { error: 'Анкета уже разблокирована.' };
  }
  if (action === 'block') return { status: 'blocked' };
  if (['approve', 'reject', 'remove'].includes(action) && current.status === 'blocked') {
    return { error: 'Сначала разблокируйте анкету.' };
  }
  if (action === 'approve') {
    return completeProfile(role, current.profile, current.educationUploaded)
      ? { clearStatus: true }
      : { error: 'Анкета не готова к публикации. Заполните её и приложите PDF для психолога.' };
  }
  if (action === 'reject') return { status: 'rejected' };
  if (action === 'remove') return { status: 'removed' };
  return {};
}
