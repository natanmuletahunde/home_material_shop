import type { Role } from '@hm/shared';
import type { NavigationProp } from '@react-navigation/native';
import type { RootStackParams } from '../../navigation/types';
import { useSession } from '../../stores/session';

/** A message belongs to one role of the person, who may be using another one now. */
async function actAs(...roles: Role[]): Promise<boolean> {
  const { user, activeRole, setActiveRole } = useSession.getState();
  if (roles.includes(activeRole)) return true;
  const role = roles.find((wanted) => user?.roles.some((grant) => grant.role === wanted));
  if (role) await setActiveRole(role);
  return role !== undefined;
}
const SHOP: Role[] = ['supplier_owner', 'supplier_staff'];

/** Opens what a message is about, such as "order/<id>". Unknown links do nothing. */
export async function openLink(
  link: string,
  navigation: Pick<NavigationProp<RootStackParams>, 'navigate'>,
): Promise<void> {
  const [kind, id = ''] = link.split('/');
  if (kind === 'order' && (await actAs('customer'))) navigation.navigate('Order', { orderId: id });
  if (kind === 'supplier-order' && (await actAs(...SHOP))) navigation.navigate('Sale', { partId: id });
  if (kind === 'delivery' && (await actAs('driver'))) navigation.navigate('Job', { deliveryId: id });
  if (kind === 'complaint') navigation.navigate('Complaint', { complaintId: id });
  if (kind === 'refunds') navigation.navigate('Refunds');
  if (kind === 'prices' && (await actAs(...SHOP))) navigation.navigate('Tabs', { screen: 'tabs.prices' });
}
