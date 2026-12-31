import { describe, expect, it } from 'vitest';
import {
  chooseAutoDiscard,
  getNextTurnPlayerId,
  getPersonalizedState,
  validateDiscard,
  validateDraw,
  validateQuickMatchDiscard,
  validateShow,
} from '../src/engine';
import { AuthoritativeGameState, Card, DEFAULT_SETTINGS } from '../src/types';

describe('Rules Engine Validations', () => {
  const hand: Card[] = [
    { id: 'c1', suit: 'H', rank: '7' },
    { id: 'c2', suit: 'S', rank: '7' },
    { id: 'c3', suit: 'D', rank: '7' },
    { id: 'c4', suit: 'C', rank: 'K' },
    { id: 'c5', suit: 'H', rank: '2' },
  ];

  it('validates single card discard', () => {
    const res = validateDiscard(hand, ['c4']);
    expect(res.valid).toBe(true);
    expect(res.cards).toHaveLength(1);
    expect(res.cards?.[0].id).toBe('c4');
  });

  it('validates multi-card discard with same rank', () => {
    const res = validateDiscard(hand, ['c1', 'c2', 'c3']);
    expect(res.valid).toBe(true);
    expect(res.cards).toHaveLength(3);
  });

  it('rejects multi-card discard with mixed ranks', () => {
    const res = validateDiscard(hand, ['c1', 'c4']); // 7 and K
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/same rank/i);
  });

  it('rejects empty discard selection', () => {
    const res = validateDiscard(hand, []);
    expect(res.valid).toBe(false);
  });

  it('rejects card not in hand', () => {
    const res = validateDiscard(hand, ['fake-card-id']);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/not in your hand/i);
  });

  it('validates quick match discard when rank matches top discard', () => {
    const topDiscard: Card = { id: 'top', suit: 'D', rank: '7' };
    const res = validateQuickMatchDiscard(hand, ['c1', 'c2'], topDiscard);
    expect(res.valid).toBe(true);
  });

  it('rejects quick match discard when rank does not match top discard', () => {
    const topDiscard: Card = { id: 'top', suit: 'D', rank: '8' };
    const res = validateQuickMatchDiscard(hand, ['c1'], topDiscard, false);
    expect(res.valid).toBe(false);
    expect(res.error).toBeDefined();
    expect(res.error?.toLowerCase()).toContain('not match');
  });

  it('allows external joker to match any top discard level when external jokers are enabled', () => {
    const jokerHand: Card[] = [
      { id: 'j1', suit: 'JOKER', rank: 'JOKER', isJoker: true },
    ];
    const topDiscard: Card = { id: 'top', suit: 'D', rank: '8' };
    const res = validateQuickMatchDiscard(jokerHand, ['j1'], topDiscard, true);
    expect(res.valid).toBe(true);
  });

  it('validates draw from stock when stock has cards', () => {
    const res = validateDraw('stock', undefined, 10, null);
    expect(res.valid).toBe(true);
  });

  it('rejects draw from stock when stock is empty', () => {
    const res = validateDraw('stock', undefined, 0, null);
    expect(res.valid).toBe(false);
  });

  it('validates draw from discard pile when a single card was discarded', () => {
    const lastDiscard: Card[] = [{ id: 'd1', suit: 'S', rank: 'Q' }];
    const res = validateDraw('discard', undefined, 10, lastDiscard);
    expect(res.valid).toBe(true);
    expect(res.chosenCard?.id).toBe('d1');
  });

  it('allows picking a specific card when a set of cards was discarded', () => {
    const lastDiscard: Card[] = [
      { id: 'd1', suit: 'S', rank: '9' },
      { id: 'd2', suit: 'H', rank: '9' },
    ];
    const res = validateDraw('discard', 'd2', 10, lastDiscard);
    expect(res.valid).toBe(true);
    expect(res.chosenCard?.id).toBe('d2');
  });

  it('rejects picking a card not in the discard set', () => {
    const lastDiscard: Card[] = [{ id: 'd1', suit: 'S', rank: '9' }];
    const res = validateDraw('discard', 'unrelated', 10, lastDiscard);
    expect(res.valid).toBe(false);
  });

  it('validates show only when hand total is <= showLimit in action phase', () => {
    const showLimitSettings = { ...DEFAULT_SETTINGS, showLimit: 10 };
    const lowHand: Card[] = [
      { id: '1', suit: 'H', rank: '2' },
      { id: '2', suit: 'S', rank: '3' },
    ]; // total 5 <= limit 10

    const validShow = validateShow(lowHand, showLimitSettings, 'action');
    expect(validShow.valid).toBe(true);

    const highHand: Card[] = [
      { id: '1', suit: 'H', rank: 'K' },
      { id: '2', suit: 'S', rank: '10' },
    ]; // total 20 > 10

    const invalidShowTotal = validateShow(highHand, showLimitSettings, 'action');
    expect(invalidShowTotal.valid).toBe(false);
    expect(invalidShowTotal.error).toMatch(/exceeds/i);

    const invalidShowPhase = validateShow(lowHand, showLimitSettings, 'draw');
    expect(invalidShowPhase.valid).toBe(false);
    expect(invalidShowPhase.error).toMatch(/start of your turn/i);

    // No limit option (default showLimit = 0) allows any hand total to call show
    const validNoLimitShow = validateShow(highHand, DEFAULT_SETTINGS, 'action');
    expect(validNoLimitShow.valid).toBe(true);
  });

  it('chooses the highest card for auto discard', () => {
    const testHand: Card[] = [
      { id: 'c1', suit: 'H', rank: '2' },
      { id: 'c2', suit: 'S', rank: 'K' }, // 10
      { id: 'c3', suit: 'D', rank: '5' },
    ];

    const autoCard = chooseAutoDiscard(testHand, DEFAULT_SETTINGS);
    expect(autoCard.id).toBe('c2');
  });

  it('auto discard never picks a 0-pt joker/cut-joker over higher value cards and respects actual face values', () => {
    const testHand: Card[] = [
      { id: 'j1', suit: 'JOKER', rank: 'JOKER', isJoker: true }, // 0
      { id: 'cut', suit: 'S', rank: 'K' }, // 0 (cut joker)
      { id: 'q', suit: 'H', rank: 'Q' }, // 12
      { id: 'n9', suit: 'D', rank: '9' }, // 9
    ];
    const cutJoker: Card = { id: 'cut-ref', suit: 'C', rank: 'K' };
    const settings = { ...DEFAULT_SETTINGS, faceCardValue: 'actual' as const, externalJokers: true };

    const autoCard = chooseAutoDiscard(testHand, settings, cutJoker);
    expect(autoCard.id).toBe('q');
  });

  it('rotates turns clockwise skipping eliminated players and spectators', () => {
    const players = [
      { id: 'p1', isEliminated: false, isSpectator: false },
      { id: 'p2', isEliminated: true, isSpectator: false },
      { id: 'p3', isEliminated: false, isSpectator: false },
      { id: 'p4', isEliminated: false, isSpectator: true },
    ];

    expect(getNextTurnPlayerId(players, 'p1')).toBe('p3');
    expect(getNextTurnPlayerId(players, 'p3')).toBe('p1');
  });

  it('allows spectators and eliminated players to spectate one active player hand, while blocking active players', () => {
    const authState: AuthoritativeGameState = {
      roomCode: 'TEST',
      status: 'playing',
      roundNumber: 2,
      settings: { ...DEFAULT_SETTINGS },
      players: [
        {
          id: 'p1',
          name: 'ActiveOne',
          isHost: true,
          connected: true,
          isSpectator: false,
          cardCount: 2,
          score: 20,
          roundScores: [20],
          isEliminated: false,
          sessionToken: 't1',
          spectatingPlayerId: 'p2', // Should be ignored since p1 is NOT eliminated or spectator
        },
        {
          id: 'p2',
          name: 'ActiveTwo',
          isHost: false,
          connected: true,
          isSpectator: false,
          cardCount: 2,
          score: 30,
          roundScores: [30],
          isEliminated: false,
          sessionToken: 't2',
        },
        {
          id: 'p3',
          name: 'EliminatedPlayer',
          isHost: false,
          connected: true,
          isSpectator: false,
          cardCount: 0,
          score: 110,
          roundScores: [110],
          isEliminated: true,
          sessionToken: 't3',
          spectatingPlayerId: 'p2',
        },
        {
          id: 'p4',
          name: 'SpectatorViewer',
          isHost: false,
          connected: true,
          isSpectator: true,
          cardCount: 0,
          score: 0,
          roundScores: [],
          isEliminated: false,
          sessionToken: 't4',
          spectatingPlayerId: 'p1',
        },
      ],
      currentTurnPlayerId: 'p1',
      turnPhase: 'action',
      turnStartTime: null,
      turnExpiresAt: null,
      dealerPlayerId: 'p1',
      hands: {
        p1: [
          { id: 'c1', suit: 'H', rank: '4' },
          { id: 'c2', suit: 'S', rank: '5' },
        ],
        p2: [
          { id: 'c3', suit: 'D', rank: 'K' },
          { id: 'c4', suit: 'C', rank: '2' },
        ],
      },
      stock: [],
      discardPile: [{ id: 'd1', suit: 'H', rank: '9' }],
      cutJoker: null,
      lastDiscard: null,
      lastAction: {
        playerId: 'p2',
        playerName: 'ActiveTwo',
        type: 'draw_stock',
        drawSource: 'stock',
        timestamp: 1000,
      },
      availablePickupCards: null,
      roundResults: null,
      activityLog: [],
      actionSeq: 5,
      gameWinnerId: null,
      lastActiveTimestamp: 1000,
    };

    // Active player p1 MUST NOT see p2's hand
    const p1State = getPersonalizedState(authState, 'p1');
    expect(p1State.isEliminated).toBe(false);
    expect(p1State.spectatingPlayerId).toBeNull();
    expect(p1State.spectatedHand).toBeNull();
    expect(p1State.lastAction?.type).toBe('draw_stock');

    // Eliminated player p3 CAN see p2's hand and hand total
    const p3State = getPersonalizedState(authState, 'p3');
    expect(p3State.isEliminated).toBe(true);
    expect(p3State.spectatingPlayerId).toBe('p2');
    expect(p3State.spectatedHand).toHaveLength(2);
    expect(p3State.spectatedHandTotal).toBe(12); // K(10) + 2(2)

    // Pure spectator p4 CAN see p1's hand and hand total
    const p4State = getPersonalizedState(authState, 'p4');
    expect(p4State.isSpectator).toBe(true);
    expect(p4State.spectatingPlayerId).toBe('p1');
    expect(p4State.spectatedHand).toHaveLength(2);
    expect(p4State.spectatedHandTotal).toBe(9); // 4 + 5

    // If p1 disables spectating, p4 MUST NOT receive p1's hand
    const privateState: AuthoritativeGameState = {
      ...authState,
      players: authState.players.map((p) =>
        p.id === 'p1' ? { ...p, allowSpectate: false } : p
      ),
    };
    const p4PrivateView = getPersonalizedState(privateState, 'p4');
    expect(p4PrivateView.spectatingPlayerId).toBeNull();
    expect(p4PrivateView.spectatedHand).toBeNull();
    expect(p4PrivateView.players.find((p) => p.id === 'p1')?.allowSpectate).toBe(false);
  });

  it('computes rejoin availability and highest running score once per eliminated player', () => {
    const baseState: AuthoritativeGameState = {
      roomCode: 'REJN',
      status: 'round_end',
      roundNumber: 3,
      settings: { ...DEFAULT_SETTINGS, allowRejoin: true },
      players: [
        {
          id: 'p1',
          name: 'A',
          isHost: true,
          connected: true,
          isSpectator: false,
          cardCount: 0,
          score: 120,
          roundScores: [40, 40, 40],
          isEliminated: false,
          sessionToken: 't1',
        },
        {
          id: 'p2',
          name: 'B',
          isHost: false,
          connected: true,
          isSpectator: false,
          cardCount: 0,
          score: 175, // highest active running score
          roundScores: [60, 60, 55],
          isEliminated: false,
          sessionToken: 't2',
        },
        {
          id: 'p3',
          name: 'C',
          isHost: false,
          connected: true,
          isSpectator: false,
          cardCount: 0,
          score: 215,
          roundScores: [80, 75, 60],
          isEliminated: true,
          hasRejoined: false,
          sessionToken: 't3',
        },
      ],
      currentTurnPlayerId: null,
      turnPhase: 'action',
      turnStartTime: null,
      turnExpiresAt: null,
      dealerPlayerId: 'p1',
      hands: {},
      stock: [],
      discardPile: [],
      cutJoker: null,
      lastDiscard: null,
      lastAction: null,
      availablePickupCards: null,
      roundResults: null,
      activityLog: [],
      actionSeq: 10,
      gameWinnerId: null,
      lastActiveTimestamp: 1000,
    };

    // Eliminated player who has not yet rejoined gets canRejoin=true and highest active score (175)
    const p3View = getPersonalizedState(baseState, 'p3');
    expect(p3View.canRejoin).toBe(true);
    expect(p3View.rejoinScore).toBe(175);

    // Once player has already rejoined once, cannot rejoin again
    const alreadyRejoined: AuthoritativeGameState = {
      ...baseState,
      players: baseState.players.map((p) =>
        p.id === 'p3' ? { ...p, hasRejoined: true } : p
      ),
    };
    const p3UsedView = getPersonalizedState(alreadyRejoined, 'p3');
    expect(p3UsedView.canRejoin).toBe(false);
    expect(p3UsedView.rejoinScore).toBeNull();

    // When allowRejoin setting is disabled, cannot rejoin
    const disabledView = getPersonalizedState(
      { ...baseState, settings: { ...baseState.settings, allowRejoin: false } },
      'p3'
    );
    expect(disabledView.canRejoin).toBe(false);
  });

  it('never exposes bot player hands via spectating and always marks bots allowSpectate=false', () => {
    const authState: AuthoritativeGameState = {
      roomCode: 'BOTS',
      status: 'playing',
      roundNumber: 1,
      settings: { ...DEFAULT_SETTINGS },
      players: [
        {
          id: 'p1',
          name: 'Human',
          isHost: true,
          connected: true,
          isSpectator: false,
          cardCount: 5,
          score: 0,
          roundScores: [],
          isEliminated: false,
          sessionToken: 't1',
        },
        {
          id: 'bot1',
          name: 'RoboAce',
          isBot: true,
          isHost: false,
          connected: true,
          isSpectator: false,
          cardCount: 5,
          score: 0,
          roundScores: [],
          isEliminated: false,
          allowSpectate: true, // even if mistakenly true, engine enforces false
          sessionToken: 'bt1',
        },
        {
          id: 'spec1',
          name: 'Watcher',
          isHost: false,
          connected: true,
          isSpectator: true,
          cardCount: 0,
          score: 0,
          roundScores: [],
          isEliminated: false,
          spectatingPlayerId: 'bot1',
          sessionToken: 'ts1',
        },
      ],
      currentTurnPlayerId: 'bot1',
      turnPhase: 'action',
      turnStartTime: null,
      turnExpiresAt: null,
      dealerPlayerId: 'p1',
      hands: {
        p1: [{ id: 'c1', suit: 'H', rank: '4' }],
        bot1: [{ id: 'c2', suit: 'S', rank: 'A' }],
      },
      stock: [],
      discardPile: [{ id: 'd1', suit: 'D', rank: '7' }],
      cutJoker: null,
      lastDiscard: null,
      lastAction: null,
      availablePickupCards: null,
      roundResults: null,
      activityLog: [],
      actionSeq: 1,
      gameWinnerId: null,
      lastActiveTimestamp: 1000,
    };

    const specView = getPersonalizedState(authState, 'spec1');
    expect(specView.spectatingPlayerId).toBeNull();
    expect(specView.spectatedHand).toBeNull();
    expect(specView.spectatedHandTotal).toBeNull();
    const botPublic = specView.players.find((p) => p.id === 'bot1');
    expect(botPublic?.isBot).toBe(true);
    expect(botPublic?.allowSpectate).toBe(false);
  });
});
