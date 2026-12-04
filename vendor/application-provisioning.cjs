"use strict";
// Verified backend provisioning routine; no CLI or destructive tools are bundled.
class ConsoleError extends Error {}
function validateAdmin(input) {
  if (!['super_admin', 'church_admin'].includes(input.role))
    throw new ConsoleError('Only super_admin and church_admin can be provisioned here.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))
    throw new ConsoleError('Enter a valid email.');
  if (!input.firstName.trim() || !input.lastName.trim())
    throw new ConsoleError('First and last names are required.');
  if (
    !['new', 'existing'].includes(input.authMode) ||
    !['new', 'existing'].includes(input.churchMode)
  )
    throw new ConsoleError('Choose new or existing account/church mode.');
  if (
    input.authMode === 'new' &&
    !(
      input.password.length >= 12 &&
      /[a-z]/.test(input.password) &&
      /[A-Z]/.test(input.password) &&
      /\d/.test(input.password) &&
      /[^a-zA-Z0-9]/.test(input.password)
    )
  )
    throw new ConsoleError(
      'Use at least 12 password characters with uppercase, lowercase, number and symbol.',
    );
  const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
  if (input.authMode === 'existing' && !uuid.test(input.authId))
    throw new ConsoleError('Existing authentication user ID must be a UUID.');
  if (input.churchMode === 'existing' && !uuid.test(input.churchId))
    throw new ConsoleError('Existing church ID must be a UUID.');
  if (input.churchMode === 'new' && !input.churchName.trim())
    throw new ConsoleError('A new church needs a name.');
}
async function provisionAdmin(db, auth, input) {
  validateAdmin(input);
  const role = await db.role.findFirst({
    where: { name: input.role, church_id: null },
    include: { _count: { select: { permissions: true } } },
  });
  if (!role?._count.permissions)
    throw new ConsoleError('Seed the reference permissions before creating an administrator.');
  if (
    await db.profile.findFirst({ where: { email: { equals: input.email, mode: 'insensitive' } } })
  )
    throw new ConsoleError(
      'A profile already uses this email. Existing roles are never changed by this action.',
    );
  if (
    input.churchMode === 'existing' &&
    !(await db.church.findFirst({
      where: { id: input.churchId, archived_at: null },
      select: { id: true },
    }))
  )
    throw new ConsoleError('The selected active church does not exist.');
  let userId;
  let createdAuth = false;
  if (input.authMode === 'existing') {
    const result = await auth.getUserById(input.authId);
    if (
      result.error ||
      !result.data?.user ||
      result.data.user.email?.toLowerCase() !== input.email.toLowerCase()
    )
      throw new ConsoleError('Existing auth ID and email do not match. No account was changed.');
    userId = result.data.user.id;
    if (await db.profile.findUnique({ where: { user_id: userId } }))
      throw new ConsoleError(
        'This auth user already has an application profile; automatic role promotion is refused.',
      );
  } else {
    const result = await auth.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { first_name: input.firstName, last_name: input.lastName },
    });
    if (result.error || !result.data?.user)
      throw new ConsoleError(
        'Authentication account creation failed. Existing logins are never adopted or reset automatically. To link an orphan account, choose existing auth ID explicitly.',
      );
    userId = result.data.user.id;
    createdAuth = true;
  }
  try {
    return await db.$transaction(
      async (tx) => {
        const church =
          input.churchMode === 'new'
            ? await tx.church.create({ data: { name: input.churchName, email: input.email } })
            : await tx.church.findFirst({ where: { id: input.churchId, archived_at: null } });
        if (!church) throw new ConsoleError('The selected church is no longer active.');
        // Match signup onboarding before database-enforced branch/staff limits.
        // This selects the base plan without granting any paid access interval.
        if (input.churchMode === 'new')
          await tx.platformSubscription.create({
            data: { church_id: church.id, plan: 'essentials', cycle: 'monthly' },
          });
        const branch =
          (await tx.branch.findFirst({
            where: { church_id: church.id, is_headquarters: true, archived_at: null },
          })) ||
          (await tx.branch.create({
            data: { church_id: church.id, name: 'Headquarters', is_headquarters: true },
          }));
        const profile = await tx.profile.create({
          data: {
            user_id: userId,
            church_id: church.id,
            branch_id: branch.id,
            role: [input.role],
            is_admin_hq: true,
            first_name: input.firstName,
            last_name: input.lastName,
            email: input.email,
            phone: input.phone || null,
          },
        });
        await tx.auditLog.create({
          data: {
            church_id: church.id,
            user_id: userId,
            entity: 'profile',
            entity_id: profile.id,
            action: 'CREATE',
            user_agent: 'BelivrHQ operations console',
            new_values: { role: [input.role], is_admin_hq: true, provisioning: input.authMode },
          },
        });
        return {
          profileId: profile.id,
          churchId: church.id,
          branchId: branch.id,
          role: input.role,
        };
      },
      { isolationLevel: 'Serializable', timeout: 15000 },
    );
  } catch (error) {
    if (createdAuth) {
      const cleanup = await auth.deleteUser(userId).catch(() => ({ error: true }));
      if (cleanup.error)
        throw new ConsoleError(
          `Database provisioning failed and auth cleanup failed. Review orphan authentication user ${userId} before retrying; no password was logged.`,
        );
      throw new ConsoleError(
        'Database provisioning failed; the newly created auth account was removed. Existing accounts were untouched.',
      );
    }
    throw error;
  }
}

module.exports={validateAdmin,provisionAdmin};
