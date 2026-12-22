import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  Calendar,
  CheckCircle2,
  Download,
  HeartHandshake,
  MapPin,
  Receipt,
  RotateCw,
  ShieldCheck,
  Ticket,
  X,
} from 'lucide-react';
import {
  formatMoney,
  getVolunteerTier,
  playCardFlipTone,
  playSuccessChime,
} from '../services/refData';
import { DisplayCurrency, Lang, SiteBooking, SiteUser, VolunteerApplication } from '../types';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

function seedHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildQrGrid(code: string, size = 11): boolean[][] {
  const grid: boolean[][] = [];
  let s = seedHash(code || 'SE-2026');
  const isFinder = (r: number, c: number) =>
    (r < 4 && c < 4) || (r < 4 && c >= size - 4) || (r >= size - 4 && c < 4);
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      if (isFinder(r, c)) {
        const lr = r >= size - 4 ? r - (size - 4) : r;
        const lc = c >= size - 4 ? c - (size - 4) : c;
        const outer = lr === 0 || lr === 3 || lc === 0 || lc === 3;
        const center = lr === 1 || lr === 2 ? lc === 1 || lc === 2 : false;
        row.push(outer || (lr === 1 && lc === 1) || center);
      } else {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        row.push((s & 3) !== 0 && ((s >>> 4) & 1) === 1);
      }
    }
    grid.push(row);
  }
  return grid;
}

function triggerCanvasDownload(canvas: HTMLCanvasElement, filename: string) {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  code: string,
  x: number,
  y: number,
  boxSize: number
) {
  const grid = buildQrGrid(code, 11);
  const pad = Math.round(boxSize * 0.08);
  const cell = (boxSize - pad * 2) / grid.length;
  ctx.fillStyle = '#ffffff';
  drawRoundRect(ctx, x, y, boxSize, boxSize, 14);
  ctx.fill();
  ctx.fillStyle = '#111115';
  grid.forEach((row, r) => {
    row.forEach((on, c) => {
      if (on) {
        ctx.fillRect(x + pad + c * cell, y + pad + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    });
  });
}

function drawBarcodeOnCanvas(
  ctx: CanvasRenderingContext2D,
  code: string,
  x: number,
  y: number,
  width: number,
  height: number
) {
  let s = seedHash(code);
  let cx = x;
  ctx.fillStyle = '#f5f2ed';
  while (cx < x + width - 4) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const barW = 2 + (s % 5);
    const gap = 2 + ((s >>> 3) % 4);
    ctx.fillRect(cx, y, Math.min(barW, x + width - cx), height);
    cx += barW + gap;
  }
}

export function downloadTicketPng(booking: SiteBooking) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const ticketCode = booking.ticketCode || `SE-TKT-${String(booking.id).padStart(4, '0')}`;
  const receiptNumber = booking.receiptNumber || `SE-RCP-${String(booking.id).padStart(4, '0')}`;
  const seat = booking.seatSection || `${booking.tier} · Priority Entry`;
  const qty = booking.quantity || 1;
  const total = booking.priceEur || 0;

  // Obsidian outer canvas
  ctx.fillStyle = '#09090d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Main ticket card
  const grad = ctx.createLinearGradient(0, 0, 1440, 640);
  grad.addColorStop(0, '#14131a');
  grad.addColorStop(0.55, '#191512');
  grad.addColorStop(1, '#101614');
  drawRoundRect(ctx, 40, 40, 1360, 560, 36);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(201,168,124,0.65)';
  ctx.stroke();

  // Ambient champagne glow
  const glow = ctx.createRadialGradient(260, 120, 10, 260, 120, 420);
  glow.addColorStop(0, 'rgba(201,168,124,0.18)');
  glow.addColorStop(1, 'rgba(201,168,124,0)');
  ctx.fillStyle = glow;
  drawRoundRect(ctx, 40, 40, 1360, 560, 36);
  ctx.fill();

  // Perforation divider & notches
  ctx.save();
  ctx.setLineDash([12, 12]);
  ctx.strokeStyle = 'rgba(201,168,124,0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(980, 72);
  ctx.lineTo(980, 568);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#09090d';
  ctx.beginPath();
  ctx.arc(980, 40, 26, 0, Math.PI * 2);
  ctx.arc(980, 600, 26, 0, Math.PI * 2);
  ctx.fill();

  // Left main pass content
  ctx.fillStyle = '#c9a87c';
  ctx.font = '700 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('STEPHAN EICHER · OFFICIAL CONCERT E-TICKET', 96, 118);

  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 18px ui-monospace, monospace';
  ctx.fillText('● CONFIRMED & VERIFIED', 96, 154);

  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 56px Georgia, serif';
  ctx.fillText(booking.venue.slice(0, 28), 96, 232);

  ctx.fillStyle = '#d4cdc2';
  ctx.font = '400 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${booking.tier}  ·  ${qty} Guest${qty > 1 ? 's' : ''}`, 96, 280);

  // Meta grid
  const drawMeta = (label: string, val: string, x: number, y: number, color = '#f5f2ed') => {
    ctx.fillStyle = '#9c9589';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(label.toUpperCase(), x, y);
    ctx.fillStyle = color;
    ctx.font = '600 24px ui-monospace, monospace';
    ctx.fillText(val.slice(0, 34), x, y + 32);
  };

  drawMeta('Concert Date', booking.date, 96, 360);
  drawMeta('Guest Holder', booking.clientName, 360, 360);
  drawMeta('Seating / Zone', seat, 96, 448, '#ffd86b');
  drawMeta('Receipt / Total', `${receiptNumber} · €${total.toLocaleString('en-US')}`, 96, 526, '#2ed47a');

  // Right stub QR & Serial
  ctx.fillStyle = '#c9a87c';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ADMIT ' + qty, 1190, 118);

  drawQrOnCanvas(ctx, ticketCode, 1085, 146, 210);

  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 19px ui-monospace, monospace';
  ctx.fillText(ticketCode, 1190, 398);

  ctx.fillStyle = '#9c9589';
  ctx.font = '500 14px system-ui, sans-serif';
  ctx.fillText('Present at venue concierge desk', 1190, 428);

  drawBarcodeOnCanvas(ctx, `${ticketCode}-${receiptNumber}`, 1052, 464, 276, 58);

  ctx.fillStyle = '#2ed47a';
  ctx.font = '600 15px ui-monospace, monospace';
  ctx.fillText(`PAY: ${(booking.paymentStatus || 'confirmed').toUpperCase()}`, 1190, 554);

  ctx.textAlign = 'left';
  triggerCanvasDownload(canvas, `Stephan-Eicher-Ticket-${ticketCode}.png`);
}

export function downloadReceiptPng(booking: SiteBooking) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1480;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const receiptNumber = booking.receiptNumber || `SE-RCP-${String(booking.id).padStart(4, '0')}`;
  const ticketCode = booking.ticketCode || `SE-TKT-${String(booking.id).padStart(4, '0')}`;
  const qty = booking.quantity || 1;
  const total = booking.priceEur || 0;
  const unitPrice = Math.round(total / Math.max(1, qty));
  const issuedDate = (booking.issuedAt || booking.createdAt || new Date().toISOString()).slice(0, 10);

  ctx.fillStyle = '#faf8f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header band
  ctx.fillStyle = '#121216';
  ctx.fillRect(0, 0, canvas.width, 250);
  ctx.fillStyle = '#c9a87c';
  ctx.fillRect(0, 246, canvas.width, 6);

  ctx.fillStyle = '#c9a87c';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('STEPHAN EICHER · TOUR CONCIERGE & MANAGEMENT', 80, 96);
  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 54px Georgia, serif';
  ctx.fillText('Official Payment Receipt', 80, 168);
  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 22px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(receiptNumber, 1120, 112);
  ctx.fillStyle = '#cfc8be';
  ctx.font = '500 18px ui-monospace, monospace';
  ctx.fillText(`Issued: ${issuedDate}`, 1120, 152);
  ctx.fillText(`Status: ${(booking.paymentStatus || 'CONFIRMED').toUpperCase()}`, 1120, 186);
  ctx.textAlign = 'left';

  // Billed to
  ctx.fillStyle = '#6f6a62';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('BILLED TO', 80, 336);
  ctx.fillStyle = '#141418';
  ctx.font = '700 32px Georgia, serif';
  ctx.fillText(booking.clientName, 80, 378);
  ctx.fillStyle = '#4f4b45';
  ctx.font = '400 22px system-ui, sans-serif';
  ctx.fillText(booking.clientEmail, 80, 412);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#6f6a62';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('EVENT & TICKET CODE', 1120, 336);
  ctx.fillStyle = '#141418';
  ctx.font = '700 26px ui-monospace, monospace';
  ctx.fillText(ticketCode, 1120, 376);
  ctx.fillStyle = '#4f4b45';
  ctx.font = '400 20px system-ui, sans-serif';
  ctx.fillText(`${booking.venue} · ${booking.date}`, 1120, 412);
  ctx.textAlign = 'left';

  // Itemized box
  drawRoundRect(ctx, 80, 488, 1040, 340, 22);
  ctx.fillStyle = '#f2ede4';
  ctx.fill();
  ctx.strokeStyle = '#dfd5c6';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#6f6a62';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('DESCRIPTION', 120, 542);
  ctx.textAlign = 'right';
  ctx.fillText('QTY', 760, 542);
  ctx.fillText('UNIT PRICE', 920, 542);
  ctx.fillText('AMOUNT', 1080, 542);
  ctx.textAlign = 'left';

  ctx.strokeStyle = '#d4c9b8';
  ctx.beginPath();
  ctx.moveTo(120, 566);
  ctx.lineTo(1080, 566);
  ctx.stroke();

  ctx.fillStyle = '#141418';
  ctx.font = '700 26px Georgia, serif';
  ctx.fillText(`${booking.venue} — ${booking.tier}`, 120, 622);
  ctx.fillStyle = '#5f5951';
  ctx.font = '400 20px system-ui, sans-serif';
  ctx.fillText(`Seating: ${booking.seatSection || booking.tier} · Date: ${booking.date}`, 120, 658);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#141418';
  ctx.font = '600 24px ui-monospace, monospace';
  ctx.fillText(String(qty), 760, 626);
  ctx.fillText(`€${unitPrice.toLocaleString('en-US')}`, 920, 626);
  ctx.fillText(`€${total.toLocaleString('en-US')}`, 1080, 626);
  ctx.textAlign = 'left';

  ctx.strokeStyle = '#d4c9b8';
  ctx.beginPath();
  ctx.moveTo(120, 712);
  ctx.lineTo(1080, 712);
  ctx.stroke();

  ctx.fillStyle = '#141418';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('TOTAL PAID (EUR)', 120, 774);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0e7a43';
  ctx.font = '700 40px ui-monospace, monospace';
  ctx.fillText(`€${total.toLocaleString('en-US')}`, 1080, 780);
  ctx.textAlign = 'left';

  // Payment details & note
  ctx.fillStyle = '#141418';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('Confirmation Details', 80, 910);
  ctx.fillStyle = '#4f4b45';
  ctx.font = '400 20px ui-monospace, monospace';
  ctx.fillText(`Payment Reference: ${booking.paymentReference || 'Verified Direct Settlement'}`, 80, 956);
  ctx.fillText(`Reservation ID: #${String(booking.id).padStart(4, '0')}`, 80, 994);
  if (booking.adminNote) {
    ctx.fillStyle = '#0e7a43';
    ctx.font = '500 20px system-ui, sans-serif';
    ctx.fillText(`Management Note: ${booking.adminNote.slice(0, 78)}`, 80, 1044);
  }

  // Stamp & QR footer
  drawQrOnCanvas(ctx, `${receiptNumber}|${ticketCode}`, 80, 1140, 190);
  ctx.fillStyle = '#141418';
  ctx.font = '700 22px Georgia, serif';
  ctx.fillText('Digitally Authenticated & Issued', 310, 1204);
  ctx.fillStyle = '#5f5951';
  ctx.font = '400 18px system-ui, sans-serif';
  ctx.fillText('This receipt confirms your official reservation and settled ticket', 310, 1244);
  ctx.fillText('allocation for the Stephan Eicher European Concert Series.', 310, 1274);
  ctx.fillStyle = '#9a7e53';
  ctx.font = '600 16px ui-monospace, monospace';
  ctx.fillText('martinantoinede@gmail.com  ·  +1 803 346 8175', 310, 1316);

  triggerCanvasDownload(canvas, `Stephan-Eicher-Receipt-${receiptNumber}.png`);
}

export function downloadVolunteerPassPng(app: VolunteerApplication) {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 880;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const passCode = app.accessPassCode || `SE-VOL-${String(app.id).padStart(4, '0')}`;
  const issuedDate = (app.approvedAt || app.createdAt || new Date().toISOString()).slice(0, 10);

  ctx.fillStyle = '#08080b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer glowing holographic frame
  const bgGrad = ctx.createLinearGradient(0, 0, 1400, 880);
  bgGrad.addColorStop(0, '#101614');
  bgGrad.addColorStop(0.42, '#17131a');
  bgGrad.addColorStop(1, '#1d160e');
  drawRoundRect(ctx, 48, 48, 1304, 784, 48);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  const borderGrad = ctx.createLinearGradient(48, 48, 1352, 832);
  borderGrad.addColorStop(0, '#2ed47a');
  borderGrad.addColorStop(0.5, '#c9a87c');
  borderGrad.addColorStop(1, '#ffd86b');
  ctx.lineWidth = 5;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  // Ambient emerald & gold radial glows
  const g1 = ctx.createRadialGradient(220, 180, 20, 220, 180, 480);
  g1.addColorStop(0, 'rgba(46,212,122,0.22)');
  g1.addColorStop(1, 'rgba(46,212,122,0)');
  ctx.fillStyle = g1;
  drawRoundRect(ctx, 48, 48, 1304, 784, 48);
  ctx.fill();

  const g2 = ctx.createRadialGradient(1180, 680, 20, 1180, 680, 480);
  g2.addColorStop(0, 'rgba(201,168,124,0.24)');
  g2.addColorStop(1, 'rgba(201,168,124,0)');
  ctx.fillStyle = g2;
  drawRoundRect(ctx, 48, 48, 1304, 784, 48);
  ctx.fill();

  // Lanyard cutout notch
  drawRoundRect(ctx, 610, 74, 180, 22, 11);
  ctx.fillStyle = '#08080b';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,168,124,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#c9a87c';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('STEPHAN EICHER · OFFICIAL TOUR VOLUNTEER', 110, 168);

  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 20px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`● ${(app.status || 'APPROVED').toUpperCase()} ACCESS`, 1290, 168);
  ctx.textAlign = 'left';

  // Main Name & Role
  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 68px Georgia, serif';
  ctx.fillText(app.memberName.slice(0, 26), 110, 286);

  ctx.fillStyle = '#ffd86b';
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.fillText(`${app.planTitle}  ·  ${app.charityName}`, 110, 342);

  ctx.fillStyle = '#cfc8be';
  ctx.font = '400 22px ui-monospace, monospace';
  ctx.fillText(`${app.city || 'Europe'}  ·  ${app.memberEmail}  ·  ${app.availability}`, 110, 390);

  // Perks strip
  const perks = [
    { label: 'BACKSTAGE ACCESS', value: app.accessReward || 'Soundcheck & Crew Lane' },
    { label: 'EVENT PASS', value: app.passReward || 'Priority Concert Pass' },
    { label: 'MERCH REWARD', value: app.merchReward || 'Official Tour Collector Kit' },
  ];
  perks.forEach((p, idx) => {
    const px = 110 + idx * 316;
    drawRoundRect(ctx, px, 456, 292, 126, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201,168,124,0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#c9a87c';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(p.label, px + 22, 496);
    ctx.fillStyle = '#f5f2ed';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText(p.value.slice(0, 22), px + 22, 536);
  });

  // Footer verification block
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(110, 628);
  ctx.lineTo(1030, 628);
  ctx.stroke();

  ctx.fillStyle = '#9c9589';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('CREDENTIAL ID', 110, 676);
  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 28px ui-monospace, monospace';
  ctx.fillText(passCode, 110, 714);

  ctx.fillStyle = '#9c9589';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('ISSUED & VERIFIED', 540, 676);
  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 26px ui-monospace, monospace';
  ctx.fillText(issuedDate, 540, 714);

  ctx.fillStyle = '#9c9589';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('REWARD CREDIT', 820, 676);
  ctx.fillStyle = '#ffd86b';
  ctx.font = '700 26px ui-monospace, monospace';
  ctx.fillText(`+€${app.rewardEur} · +${app.rewardPoints} PTS`, 820, 714);

  ctx.fillStyle = '#cfc8be';
  ctx.font = '400 16px system-ui, sans-serif';
  ctx.fillText(
    'Present this digital pass (mobile or printed) at the Tour Volunteer Accreditation Desk.',
    110,
    776
  );

  // QR block right side
  drawQrOnCanvas(ctx, passCode, 1084, 468, 206);
  ctx.fillStyle = '#c9a87c';
  ctx.font = '600 14px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SCAN TO VERIFY', 1187, 706);
  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 15px ui-monospace, monospace';
  ctx.fillText('ZONE: CREW & VIP', 1187, 734);
  ctx.textAlign = 'left';

  triggerCanvasDownload(canvas, `Stephan-Eicher-Volunteer-Pass-${passCode}.png`);
}

export function downloadMemberCardPng(
  user: SiteUser,
  currency: DisplayCurrency = 'EUR'
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 880;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const memberCode = user.memberCode || `SE-2026-${String(user.id).padStart(4, '0')}`;
  const { currentTier } = getVolunteerTier(user.volunteerCount || 0);
  const tierName = currentTier ? currentTier.name : 'Stage Member';
  const primaryBadge =
    user.badges && user.badges.length > 0 ? user.badges[user.badges.length - 1] : 'Founding Patron';

  ctx.fillStyle = '#08080b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Metallic dark emerald-champagne body
  const bgGrad = ctx.createLinearGradient(0, 0, 1400, 880);
  bgGrad.addColorStop(0, '#101218');
  bgGrad.addColorStop(0.5, '#171310');
  bgGrad.addColorStop(1, '#0f1714');
  drawRoundRect(ctx, 48, 48, 1304, 784, 48);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  const borderGrad = ctx.createLinearGradient(48, 48, 1352, 832);
  borderGrad.addColorStop(0, '#c9a87c');
  borderGrad.addColorStop(0.5, '#ffd86b');
  borderGrad.addColorStop(1, '#2ed47a');
  ctx.lineWidth = 4;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  // Etched vinyl concentric crest motif (right decorative corner)
  ctx.save();
  ctx.strokeStyle = 'rgba(201,168,124,0.12)';
  ctx.lineWidth = 1.5;
  for (let r = 80; r <= 230; r += 26) {
    ctx.beginPath();
    ctx.arc(1180, 220, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Top Header
  ctx.fillStyle = '#c9a87c';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('STEPHAN EICHER · MEMBER & VOLUNTEER CREDENTIAL', 110, 144);

  ctx.fillStyle = '#2ed47a';
  ctx.font = '700 20px ui-monospace, monospace';
  ctx.fillText(`● VERIFIED  ·  ${tierName.toUpperCase()}`, 110, 184);

  // Identity
  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 68px Georgia, serif';
  ctx.fillText(user.name.slice(0, 26), 110, 298);

  ctx.fillStyle = '#ffd86b';
  ctx.font = '600 28px system-ui, sans-serif';
  ctx.fillText(`${primaryBadge}  ·  Level ${user.level || 1}`, 110, 352);

  ctx.fillStyle = '#cfc8be';
  ctx.font = '400 22px ui-monospace, monospace';
  ctx.fillText(`${user.email}  ·  ${user.city || 'Europe'}`, 110, 398);

  // Stats Row
  const cards = [
    { label: 'CREDENTIAL BALANCE', val: formatMoney(user.balance, currency, false), col: '#2ed47a' },
    { label: 'STAGE POINTS', val: `${user.points || 0} PTS`, col: '#ffd86b' },
    { label: 'STREAK / MISSIONS', val: `${user.checkInStreak || 0}d · ${user.volunteerCount || 0} shifts`, col: '#06b6d4' },
  ];
  cards.forEach((c, idx) => {
    const px = 110 + idx * 310;
    drawRoundRect(ctx, px, 456, 286, 120, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201,168,124,0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#a8a095';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(c.label, px + 22, 496);
    ctx.fillStyle = c.col;
    ctx.font = '700 24px ui-monospace, monospace';
    ctx.fillText(c.val.slice(0, 20), px + 22, 538);
  });

  // Footer
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(110, 628);
  ctx.lineTo(1030, 628);
  ctx.stroke();

  ctx.fillStyle = '#9c9589';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('MEMBER CREDENTIAL ID', 110, 676);
  ctx.fillStyle = '#f5f2ed';
  ctx.font = '700 30px ui-monospace, monospace';
  ctx.fillText(memberCode, 110, 718);

  ctx.fillStyle = '#cfc8be';
  ctx.font = '400 16px system-ui, sans-serif';
  ctx.fillText('Stephan Eicher Fan Circle · Tour & Charity Accreditation Portal', 110, 774);

  drawQrOnCanvas(ctx, memberCode, 1084, 468, 206);
  ctx.fillStyle = '#c9a87c';
  ctx.font = '600 14px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('OFFICIAL PASS', 1187, 706);
  ctx.textAlign = 'left';

  triggerCanvasDownload(canvas, `Stephan-Eicher-Member-Card-${memberCode}.png`);
}

export function QrSvg({ code, size = 84 }: { code: string; size?: number }) {
  const grid = useMemo(() => buildQrGrid(code, 11), [code]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid.length} ${grid.length}`}
      aria-label="Verification code"
      className="rounded-lg bg-white p-1.5 shrink-0 shadow-sm"
    >
      {grid.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111115" /> : null
        )
      )}
    </svg>
  );
}

interface BookingPassModalProps {
  open: boolean;
  lang: Lang;
  currency: DisplayCurrency;
  booking: SiteBooking | null;
  onClose: () => void;
}

export const BookingPassModal: React.FC<BookingPassModalProps> = ({
  open,
  lang,
  currency,
  booking,
  onClose,
}) => {
  const fr = lang === 'fr';
  const [view, setView] = useState<'ticket' | 'receipt'>('ticket');
  useAccessibleModal(open && Boolean(booking), onClose);

  if (!open || !booking) return null;

  const ticketCode = booking.ticketCode || `SE-TKT-${String(booking.id).padStart(4, '0')}`;
  const receiptNumber = booking.receiptNumber || `SE-RCP-${String(booking.id).padStart(4, '0')}`;
  const seat = booking.seatSection || `${booking.tier} · Priority Entry`;
  const qty = booking.quantity || 1;
  const total = booking.priceEur || 0;
  const unitPrice = Math.round(total / Math.max(1, qty));
  const issuedDate = (booking.issuedAt || booking.createdAt || new Date().toISOString()).slice(0, 10);

  return (
    <div
      className="fixed inset-0 z-[410] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-pass-modal-title"
        className="w-full max-w-[780px] max-h-[92dvh] overflow-y-auto overscroll-contain my-auto bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
          <div>
            <div className="text-[11px] font-mono-num uppercase tracking-[0.12em] text-[var(--gold)]">
              {fr ? 'Documents Officiels Émis' : 'Official Confirmation Documents'}
            </div>
            <h3 id="booking-pass-modal-title" className="font-serif-display text-2xl text-[var(--text)] mt-0.5">
              {booking.venue}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close pass preview"
            onClick={onClose}
            className="w-9 h-9 rounded-full border border-[var(--line)] bg-transparent text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-alt)] w-fit">
          <button
            type="button"
            onClick={() => setView('ticket')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              view === 'ticket'
                ? 'bg-[var(--bg-card)] text-[var(--gold)] shadow-sm'
                : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>{fr ? 'Billet E-Ticket' : 'E-Ticket Pass'}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('receipt')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              view === 'receipt'
                ? 'bg-[var(--bg-card)] text-[var(--accent-green)] shadow-sm'
                : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{fr ? 'Reçu de Paiement' : 'Payment Receipt'}</span>
          </button>
        </div>

        {view === 'ticket' ? (
          <div className="relative rounded-3xl overflow-hidden border border-[#c9a87c]/60 bg-gradient-to-br from-[#14131a] via-[#191512] to-[#101614] text-[#f5f2ed] grid grid-cols-1 md:grid-cols-12 shadow-xl">
            <div className="md:col-span-8 p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-[0.14em] text-[#c9a87c]">
                  STEPHAN EICHER · E-TICKET
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[#2ed47a] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{(booking.status || 'confirmed').toUpperCase()}</span>
                </span>
              </div>

              <div>
                <h4 className="font-serif-display text-3xl text-[#f5f2ed] leading-tight">
                  {booking.venue}
                </h4>
                <p className="text-sm text-[#cfc8be] mt-1">
                  {booking.tier} · {qty} Guest{qty > 1 ? 's' : ''}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/10 text-xs">
                <div>
                  <div className="text-[#9c9589] uppercase tracking-wider text-[10px]">Date</div>
                  <div className="font-mono-num text-sm font-semibold mt-0.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#c9a87c]" />
                    <span>{booking.date}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[#9c9589] uppercase tracking-wider text-[10px]">Holder</div>
                  <div className="text-sm font-semibold mt-0.5 truncate">{booking.clientName}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[#9c9589] uppercase tracking-wider text-[10px]">
                    Seating &amp; Allocation
                  </div>
                  <div className="font-mono-num text-sm font-semibold text-[#ffd86b] mt-0.5">
                    {seat}
                  </div>
                </div>
                {booking.adminNote && (
                  <div className="col-span-2 text-[#2ed47a] bg-[#2ed47a]/10 border border-[#2ed47a]/25 rounded-xl px-3 py-2">
                    Note: {booking.adminNote}
                  </div>
                )}
              </div>
            </div>

            <div className="md:col-span-4 border-t md:border-t-0 md:border-l border-dashed border-[#c9a87c]/40 p-6 flex flex-col items-center justify-center gap-3 bg-black/25 text-center">
              <div className="text-[11px] font-mono-num tracking-[0.14em] text-[#c9a87c] font-bold">
                ADMIT {qty}
              </div>
              <QrSvg code={ticketCode} size={112} />
              <div className="font-mono-num text-xs font-bold tracking-wider text-[#f5f2ed]">
                {ticketCode}
              </div>
              <div className="text-[11px] font-mono-num text-[#2ed47a]">
                {formatMoney(total, currency, false)} · {(booking.paymentStatus || 'confirmed').toUpperCase()}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl overflow-hidden border border-[var(--line)] bg-[#faf8f4] text-[#141418] shadow-xl">
            <div className="bg-[#121216] text-[#f5f2ed] px-6 py-5 border-b-4 border-[#c9a87c] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-mono-num tracking-[0.14em] text-[#c9a87c]">
                  STEPHAN EICHER · MANAGEMENT DESK
                </div>
                <div className="font-serif-display text-2xl mt-0.5">Official Payment Receipt</div>
              </div>
              <div className="text-right font-mono-num">
                <div className="text-sm font-bold text-[#2ed47a]">{receiptNumber}</div>
                <div className="text-[11px] text-[#cfc8be]">Issued {issuedDate}</div>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="text-[#6f6a62] uppercase font-semibold tracking-wider text-[10px]">
                    Billed To
                  </div>
                  <div className="text-base font-serif-display font-bold mt-0.5">
                    {booking.clientName}
                  </div>
                  <div className="text-[#5f5951]">{booking.clientEmail}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-[#6f6a62] uppercase font-semibold tracking-wider text-[10px]">
                    Ticket Reference
                  </div>
                  <div className="font-mono-num text-sm font-bold mt-0.5">{ticketCode}</div>
                  <div className="text-[#5f5951]">
                    Pay Ref: {booking.paymentReference || 'Direct Confirmation'}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#f2ede4] border border-[#dfd5c6] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-[#d4c9b8]">
                  <div>
                    <div className="font-semibold text-sm">{booking.venue} — {booking.tier}</div>
                    <div className="text-[#5f5951]">{booking.date} · {seat}</div>
                  </div>
                  <div className="font-mono-num text-right">
                    <div>{qty} × €{unitPrice.toLocaleString('en-US')}</div>
                    <div className="font-bold text-sm">€{total.toLocaleString('en-US')}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="font-semibold uppercase tracking-wider text-[11px]">
                    Total Paid ({(booking.paymentStatus || 'confirmed').toUpperCase()})
                  </span>
                  <span className="font-mono-num text-xl font-bold text-[#0e7a43]">
                    €{total.toLocaleString('en-US')}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-3">
                  <QrSvg code={`${receiptNumber}|${ticketCode}`} size={58} />
                  <div className="text-[11px] text-[#5f5951]">
                    <div className="font-semibold text-[#141418]">Digitally Verified Receipt</div>
                    <div>martinantoinede@gmail.com · +1 803 346 8175</div>
                  </div>
                </div>
                {booking.adminNote && (
                  <div className="text-xs text-[#0e7a43] font-medium">
                    Note: {booking.adminNote}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="button"
            onClick={() => downloadTicketPng(booking)}
            className="px-4 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>{fr ? 'Télécharger Billet (PNG)' : 'Download Ticket (PNG)'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadReceiptPng(booking)}
            className="px-4 py-2.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 inline-flex items-center gap-2"
          >
            <Receipt className="w-4 h-4" />
            <span>{fr ? 'Télécharger Reçu (PNG)' : 'Download Receipt (PNG)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface VolunteerPass3DModalProps {
  open: boolean;
  lang: Lang;
  muted?: boolean;
  missionsCount?: number;
  application: VolunteerApplication | null;
  onClose: () => void;
}

export const VolunteerPass3DModal: React.FC<VolunteerPass3DModalProps> = ({
  open,
  lang,
  muted = false,
  missionsCount = 1,
  application,
  onClose,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [flipped, setFlipped] = useState(false);
  useAccessibleModal(open && Boolean(application), onClose);

  if (!open || !application) return null;

  const passCode = application.accessPassCode || `SE-VOL-${String(application.id).padStart(4, '0')}`;
  const issuedDate = (application.approvedAt || application.createdAt || new Date().toISOString()).slice(0, 10);
  const { currentTier } = getVolunteerTier(Math.max(1, missionsCount));

  const handleToggleFlip = () => {
    playCardFlipTone(muted);
    setFlipped((f) => !f);
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 18,
      ry: (px - 0.5) * 20,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[410] bg-black/82 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="volunteer-pass-modal-title"
        className="w-full max-w-[600px] max-h-[92dvh] overflow-y-auto overscroll-contain my-auto bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono-num uppercase tracking-[0.14em] text-[var(--accent-green)]">
              {fr ? 'Accréditation Bénévole 3D' : '3D Volunteer Access Credential'}
              {currentTier ? ` · ${currentTier.name}` : ''}
            </div>
            <h3 id="volunteer-pass-modal-title" className="font-serif-display text-2xl text-[var(--text)] mt-0.5">
              {application.planTitle}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close volunteer pass"
            onClick={onClose}
            className="w-9 h-9 rounded-full border border-[var(--line)] bg-transparent text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive 3D Flippable Holographic Card */}
        <div
          className="relative select-none"
          style={{ perspective: 1300 }}
          onMouseMove={handleMove}
          onMouseLeave={() => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 })}
        >
          <motion.div
            animate={
              prefersReduced
                ? { rotateY: flipped ? 180 : 0 }
                : {
                    rotateX: tilt.rx,
                    rotateY: (flipped ? 180 : 0) + tilt.ry,
                  }
            }
            transition={{ type: 'spring', stiffness: 170, damping: 18 }}
            style={{ transformStyle: 'preserve-3d' }}
            className="relative w-full min-h-[340px] cursor-pointer"
            onClick={handleToggleFlip}
          >
            {/* FRONT FACE */}
            <div
              style={{ backfaceVisibility: 'hidden' }}
              className="rounded-3xl border-2 border-[#c9a87c]/75 bg-gradient-to-br from-[#0f1714] via-[#17131a] to-[#1e160d] text-[#f5f2ed] p-6 sm:p-7 min-h-[340px] flex flex-col justify-between shadow-[0_28px_70px_rgba(0,0,0,0.58)] relative overflow-hidden"
            >
              {/* Dynamic holographic shimmer tracking pointer + animated beam */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-50 transition-opacity"
                style={{
                  background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,216,107,0.3), rgba(46,212,122,0.16) 36%, transparent 68%)`,
                }}
              />
              {!prefersReduced && <div aria-hidden="true" className="holo-sweep-beam" />}

              {/* Subtle etched vinyl crest motif */}
              <svg
                aria-hidden="true"
                viewBox="0 0 180 180"
                className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 opacity-12"
              >
                <circle cx="90" cy="90" r="82" fill="none" stroke="#c9a87c" strokeWidth="1.5" />
                <circle cx="90" cy="90" r="64" fill="none" stroke="#c9a87c" strokeWidth="1" />
                <circle cx="90" cy="90" r="46" fill="none" stroke="#2ed47a" strokeWidth="1" />
              </svg>

              {/* Lanyard slot */}
              <div className="relative z-10 flex justify-center -mt-2 mb-2">
                <div className="w-20 h-2.5 rounded-full bg-black/80 border border-[#c9a87c]/40" />
              </div>

              <div className="relative z-10 flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold tracking-[0.16em] text-[#c9a87c]">
                    STEPHAN EICHER · CREW PASS
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-mono-num text-[#2ed47a] font-semibold mt-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {application.status.toUpperCase()} VOLUNTEER
                      {currentTier ? ` · ${currentTier.emblem.toUpperCase()}` : ''}
                    </span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-2xl border border-[#2ed47a]/45 bg-[#2ed47a]/12 flex items-center justify-center text-[#2ed47a] shrink-0">
                  <HeartHandshake className="w-5 h-5" />
                </div>
              </div>

              <div className="relative z-10 my-4 space-y-1.5">
                <div className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#f5f2ed] truncate">
                  {application.memberName}
                </div>
                <div className="text-sm font-medium text-[#ffd86b]">{application.planTitle}</div>
                <div className="text-xs text-[#cfc8be] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#c9a87c]" />
                    {application.city || 'Europe'}
                  </span>
                  <span>·</span>
                  <span>{application.charityName}</span>
                </div>
              </div>

              <div className="relative z-10 pt-3.5 border-t border-white/12 flex items-end justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-[#9c9589]">
                    Pass Credential
                  </div>
                  <div className="font-mono-num text-sm font-bold tracking-wider text-[#f5f2ed]">
                    {passCode}
                  </div>
                  <div className="text-[11px] font-mono-num text-[#2ed47a]">
                    +€{application.rewardEur} · +{application.rewardPoints} PTS · {issuedDate}
                  </div>
                </div>
                <QrSvg code={passCode} size={72} />
              </div>
            </div>

            {/* BACK FACE */}
            <div
              style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
              className="absolute inset-0 rounded-3xl border-2 border-[#2ed47a]/60 bg-gradient-to-br from-[#101417] via-[#131217] to-[#121916] text-[#f5f2ed] p-6 sm:p-7 flex flex-col justify-between shadow-[0_28px_70px_rgba(0,0,0,0.58)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="inline-flex items-center gap-2 text-xs font-mono-num text-[#c9a87c]">
                  <ShieldCheck className="w-4 h-4 text-[#2ed47a]" />
                  <span>AUTHORIZED ACCESS ZONES</span>
                </div>
                <span className="font-mono-num text-[11px] text-[#9c9589]">{passCode}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs my-auto py-3">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-0.5">
                  <div className="text-[10px] uppercase text-[#c9a87c]">Backstage Access</div>
                  <div className="font-semibold text-[#f5f2ed]">
                    {application.accessReward || 'Soundcheck & Hospitality Lane'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-0.5">
                  <div className="text-[10px] uppercase text-[#2ed47a]">Event Pass</div>
                  <div className="font-semibold text-[#f5f2ed]">
                    {application.passReward || 'Priority Concert Pass'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-0.5 sm:col-span-2">
                  <div className="text-[10px] uppercase text-[#ffd86b]">Merch &amp; Perks</div>
                  <div className="font-semibold text-[#f5f2ed] inline-flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-[#ffd86b]" />
                    <span>{application.merchReward || 'Official Tour Collector Kit'}</span>
                  </div>
                </div>
                {application.adminReply && (
                  <div className="p-3 rounded-xl bg-[#2ed47a]/10 border border-[#2ed47a]/30 text-[#d8f8e5] sm:col-span-2">
                    Management: {application.adminReply}
                  </div>
                )}
              </div>

              <div className="text-[11px] text-[#9c9589] pt-2 border-t border-white/10 flex items-center justify-between">
                <span>Tap card to flip back</span>
                <span className="font-mono-num text-[#c9a87c]">Availability: {application.availability}</span>
              </div>
            </div>
          </motion.div>
        </div>

        <p className="text-center text-xs text-[var(--muted)]">
          {fr
            ? 'Déplacez le curseur sur la carte pour l’effet 3D holographique ou cliquez pour la retourner.'
            : 'Hover over the card for live 3D holographic tilt, or click to flip for backstage zone details.'}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleToggleFlip}
            className="px-4 py-2.5 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--text)] hover:border-[var(--gold)] cursor-pointer inline-flex items-center gap-2"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>{flipped ? (fr ? 'Voir Face Avant' : 'Show Front') : (fr ? 'Retourner Carte' : 'Flip Card')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSuccessChime(muted);
              downloadVolunteerPassPng(application);
            }}
            className="px-5 py-2.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>{fr ? 'Télécharger Carte 3D (PNG)' : 'Download 3D Pass (PNG)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
