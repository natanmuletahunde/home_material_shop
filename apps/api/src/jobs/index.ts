import { escalateComplaints } from '../modules/complaints/complaint.service';
import { acceptUnanswered } from '../modules/deliveries/delivery.service';
import { checkStock } from '../modules/inventory/stock.service';
import { sendDueMessages } from '../modules/notifications/notification.service';
import { expireOrders } from '../modules/orders/cancel';
import { remindPayments } from '../modules/payments/payment.service';
import { closeRefunds } from '../modules/payments/refund.service';
import { checkLicences } from '../modules/suppliers/verification.service';
import { removeUnusedUploads } from '../modules/uploads/upload.service';
import { keepDemoPrices } from './demo';
import { remindPrices, removeOldDistances } from './reminders';
import type { Job } from './runner';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const JOBS: readonly Job[] = [
  { name: 'send-messages', everySeconds: 5, run: sendDueMessages },
  { name: 'keep-demo-prices', everySeconds: HOUR, run: keepDemoPrices },
  { name: 'expire-orders', everySeconds: MINUTE, run: expireOrders },
  // Asks often, so that 8 o'clock is not missed. Each shop still gets one reminder a day.
  { name: 'remind-prices', everySeconds: 10 * MINUTE, run: remindPrices },
  // Hourly, so an expired licence is noticed soon after midnight. Each reminder is still sent only once.
  { name: 'check-licences', everySeconds: HOUR, run: checkLicences },
  { name: 'remind-payments', everySeconds: HOUR, run: remindPayments },
  { name: 'close-refunds', everySeconds: HOUR, run: closeRefunds },
  { name: 'escalate-complaints', everySeconds: 10 * MINUTE, run: escalateComplaints },
  { name: 'accept-unanswered-deliveries', everySeconds: HOUR, run: acceptUnanswered },
  { name: 'check-stock', everySeconds: DAY, run: checkStock },
  { name: 'remove-unused-uploads', everySeconds: DAY, run: removeUnusedUploads },
  { name: 'remove-old-distances', everySeconds: DAY, run: removeOldDistances },
];
