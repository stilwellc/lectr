'use client';
/**
 * WHAT ELSE YOUR DESK BECOMES — the cold desk's SECTION INDEX (Oct 11
 * review, R3#2/#3): one row per room this desk doesn't have yet, each row
 * the tap that starts filling it (desk/sections FILLS — Watch buttons on
 * this page, /value, tonight's closers, /receipts). Signed out and signed
 * in alike get the taps (the signed-out branch used to print ghost rows and
 * no button). Rendered only while rooms are missing — never on a full desk.
 */
import React from 'react';
import Link from 'next/link';
import { RoomHead } from '../../head';
import { jump } from '../../rail';
import { unfilledSections } from '../sections';
import { useDesk, useDeskInternals, type DeskInternals } from '../provider';
import type { SectionProps, SectionMeta, DeskData } from '../types';

export function when(desk: DeskData, i: DeskInternals): boolean { return unfilledSections(desk, i).length > 0; }
export function meta(): SectionMeta | null { return null; }

function Tap({ href, label }: { href: string; label: string }) {
  // (Nov 30) the system pill: the arrow keeps its space (an inline-flex link
  // swallowed the space before it — "For you→")
  return href.startsWith('#')
    ? <a href={href} className="lx-pill dkx-idx-tap" onClick={e => { e.preventDefault(); jump(href.slice(1)); }}>{label} <span aria-hidden>→</span></a>
    : <Link href={href} className="lx-pill dkx-idx-tap">{label} <span aria-hidden>→</span></Link>;
}

export default function Becomes(_p: SectionProps) {
  const { desk } = useDesk();
  const i = useDeskInternals();
  const rooms = unfilledSections(desk, i);
  if (!rooms.length) return null;
  const cold = !i.deskView && desk.recs.length === 0 && desk.follows.length === 0;
  // (Nov 30) ONE row per action: the rooms that fill from the same tap share
  // it ("Watch a lot from For you" used to print three times). Desk order is
  // kept — a group sits where its first room sat.
  const groups: { key: string; tap: { label: string; href: string }; rooms: typeof rooms }[] = [];
  for (const s of rooms) {
    const tap = s.fill!.tap;
    const key = `${tap.href}|${tap.label}`;
    const g = groups.find(x => x.key === key);
    if (g) g.rooms.push(s); else groups.push({ key, tap, rooms: [s] });
  }
  return (
    <section id="becomes" className="ray-saved-section rail ray-enter ck-becomes" aria-label="What else your desk becomes">
      <div className="ns-plate" style={{ paddingTop: 18 }}>
        <RoomHead title="What else your desk becomes" style={{ marginBottom: 6 }}
          sub={cold
            ? 'Every room below fills from one tap. Private to you, synced everywhere once you sign in.'
            : `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} not on your desk yet. Each fills from the tap beside it.`} />
        <div className="dkx-idx" role="list">
          {groups.map(g => (
            <div key={g.key} className="dkx-idx-group" role="listitem">
              <div className="dkx-idx-rooms">
                {g.rooms.map(s => {
                  const M = s.mark;
                  return (
                    <p key={s.id} className="dkx-idx-room" id={`becomes-${s.id}`}>
                      <span className="dkx-idx-k">{M && <span className="ray-sect-mark ck-index-mark" aria-hidden><M size={13} /></span>}{s.label}</span>
                      <span className="dkx-idx-what">{s.fill!.text}. <span className="dkx-idx-how">{s.fill!.how.charAt(0).toUpperCase() + s.fill!.how.slice(1)}.</span></span>
                    </p>
                  );
                })}
              </div>
              <Tap href={g.tap.href} label={g.tap.label} />
            </div>
          ))}
        </div>
        {cold && (
          <div className="ck-index-ctas">
            <Link href="/value" className="lx-pill lx-pill--ink">
              Start with today&rsquo;s below-market lots
            </Link>
            <Link href="/" className="lx-pill">
              Browse the markets
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
