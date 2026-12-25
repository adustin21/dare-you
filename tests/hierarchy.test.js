/*
 * Sentence -> hierarchy corpus for the suggestion engine.
 * Each case runs the whole pipeline (dates, filler, clause cleanup, suggestions) on a fresh copy of the scenario.
 *   tree:  existing categories      tags: words the user gave a category
 *   learn: [title, path] bets the user already confirmed
 *   cases: [sentence, expected path, how]
 *     how = first   : it is the top suggestion (default)
 *           auto    : filed without asking
 *           ask     : top suggestion, but the app must NOT file it silently
 *           offered : somewhere in the list
 * Paths are compared case- and punctuation-insensitively.
 */
import { expect, test } from 'vitest';
import * as Model from '../src/logic/model.js';
import * as Tree from '../src/logic/tree.js';
import * as Cat from '../src/logic/categorizer.js';
import * as Analyze from '../src/logic/analyze.js';

const STUDENT = {
  tree: ['Studies', 'Work', 'Home', 'Health'],
  tags: { Studies: ['DC'] },
};
const LIVED_IN = {
  tree: [
    'Studies/DF posts/Paragraph finish',
    'Studies/Thesis/Chapter write',
    'Work/Shop app/Bug fix',
    'Work/Comms/Call',
    'Home/Laundry',
    'Home/Dishes',
    'Health/Gym',
    'Family/Mom',
  ],
  tags: { Studies: ['DC'], 'Work/Shop app': ['checkout'] },
};

const dev = [
  {
    name: 'empty tree: structure from the sentence alone',
    tree: [],
    cases: [
      ["I'll finish the paragraph of DF post for DC", 'DC/DF posts/Paragraph finish', 'ask'],
      ['fix bug in checkout page of shop app', 'Shop app/Checkout page/Bug fix', 'ask'],
      ['write intro for thesis', 'Thesis/Intro write'],
      ['read chapter 3 of Dune', 'Dune/Chapter read'],
      ['do the laundry', 'Laundry'],
      ['laundry', 'Laundry'],
      ['go to the gym', 'Gym'],
      ['go for a run', 'Run'],
      ['work on intro for thesis', 'Thesis/Intro'],
      ['DC: finish paragraph of DF post', 'DC/DF posts/Paragraph finish'],
      ['publish DF post for DC', 'DC/DF posts/Publish'],
    ],
  },
  {
    name: 'top levels only, DC is a tag of Studies',
    ...STUDENT,
    cases: [
      ["I'll finish the paragraph of DF post for DC", 'studies/df-posts/paragraph-finish'],
      ["i'll finish the paragraph of df post for dc by 6pm ~30m", 'studies/df-posts/paragraph-finish'],
      ['For DC, finish the paragraph of DF post', 'studies/df-posts/paragraph-finish'],
      ['finishing the last paragraph of the DF post for DC today', 'studies/df-posts/paragraph-finish'],
      ['write summary for DC', 'studies/summary-write'],
      ['do DC homework', 'studies/homework'],
    ],
  },
  {
    name: 'top levels only, DC unknown',
    tree: ['Studies', 'Work'],
    cases: [
      ["I'll finish the paragraph of DF post for DC", 'studies/df-posts/paragraph-finish', 'offered'],
      ['write intro for thesis', 'studies/thesis/intro-write', 'offered'],
    ],
  },
  {
    name: 'DC learned from one confirmation',
    tree: ['Studies', 'Work'],
    learn: [['Finish the paragraph of DF post for DC', 'Studies/DF posts/Paragraph finish']],
    cases: [
      ['finish the paragraph of DF post for DC', 'studies/df-posts/paragraph-finish', 'auto'],
      ['finish another paragraph of DF post', 'studies/df-posts/paragraph-finish', 'auto'],
      ['publish DF post', 'studies/df-posts/publish', 'ask'],
      ['write essay for DC', 'studies/essay-write', 'ask'],
    ],
  },
  {
    name: 'lived-in tree',
    ...LIVED_IN,
    cases: [
      ['finish paragraph of DF post for DC', 'studies/df-posts/paragraph-finish', 'auto'],
      ['finish the second paragraph of the DF post', 'studies/df-posts/paragraph-finish', 'auto'],
      ['edit paragraph of DF post', 'studies/df-posts/paragraph-edit', 'ask'],
      ['finish paragraph of JS post for DC', 'studies/js-posts/paragraph-finish', 'ask'],
      ['finish paragraph of JS post', 'studies/js-posts/paragraph-finish', 'ask'],
      ['fix login bug in shop app', 'work/shop-app/bug-fix', 'auto'],
      ['fix bugs in checkout', 'work/shop-app/bug-fix', 'auto'],
      ['fix bug in parser', 'work/shop-app/bug-fix', 'ask'],
      ['write chapter 4 of thesis', 'studies/thesis/chapter-write', 'auto'],
      ['write abstract for thesis', 'studies/thesis/abstract-write', 'ask'],
      ['do laundry tonight', 'home/laundry', 'auto'],
      ['wash the dishes', 'home/dishes'],
      ['hit the gym', 'health/gym'],
      ['call mom by fri', 'family/mom/call', 'ask'],
    ],
  },
  {
    name: 'found by probing',
    ...LIVED_IN,
    cases: [
      ['finish DF post', 'studies/df-posts/finish', 'ask'],
      ['post DF post', 'studies/df-posts/post', 'ask'],
      ['finish DF post paragraph for DC', 'studies/df-posts/paragraph-finish', 'auto'],
      ['finish the introduction to DF post', 'studies/df-posts/introduction-finish', 'ask'],
      ['finish DC', 'studies/finish', 'ask'],
      ['research competitors for shop app landing page', 'work/shop-app/landing-page/competitor-research', 'ask'],
      ['fix shop app header', 'work/shop-app/header-fix', 'ask'],
      ['set up CI for the shop app', 'work/shop-app/ci-set-up', 'ask'],
      ['study for math exam', 'studies/math-exam', 'ask'],
      ['fix the shop app', 'work/shop-app', 'ask'],
      [
        'I want to finally finish that stupid paragraph of the DF post, for DC',
        'studies/df-posts/paragraph-finish',
        'auto',
      ],
    ],
  },
  {
    name: 'found by probing, empty tree',
    tree: [],
    cases: [
      ['read 20 pages of War and Peace', 'War and Peace/Page read'],
      ['code review for Sam', 'Sam/Code review'],
      ['solve two exercises from algebra', 'Algebra/Exercise solve'],
    ],
  },
  {
    name: 'participants and learned verbs',
    tree: ['Work/Comms/Call', 'Work/Comms/Email', 'Home/Shopping'],
    learn: [
      ['Buy milk', 'Home/Shopping'],
      ['Buy eggs', 'Home/Shopping'],
      ['Buy bread', 'Home/Shopping'],
    ],
    cases: [
      ['buy cheese', 'home/shopping', 'auto'],
      ['buy milk', 'home/shopping', 'auto'],
      ['email Bob about invoice', 'work/comms/email'],
      ['call Ann', 'work/comms/call'],
    ],
  },
  {
    name: 'same leaf in two places',
    tree: ['Work/Shop app/Bug fix', 'Work/Blog/Bug fix'],
    cases: [
      ['fix bug in blog', 'work/blog/bug-fix', 'auto'],
      ['fix bug in shop app', 'work/shop-app/bug-fix', 'auto'],
      ['fix bug', 'work/blog/bug-fix', 'offered'],
      ['fix bug', 'work/shop-app/bug-fix', 'offered'],
    ],
  },
];

// Written together with the dev set, only looked at after tuning finished.
const heldout = [
  {
    name: 'held-out: empty tree',
    tree: [],
    cases: [
      ['prepare slides for marketing meeting on monday', 'Marketing meeting/Slide prepare'],
      ['review pull request for API gateway', 'API gateway/Pull request review'],
      ['I need to draft outline of UX article for Medium', 'Medium/UX articles/Outline draft'],
      ['dentist appointment tomorrow at 3pm', 'Dentist appointment'],
      ['solve two exercises from linear algebra', 'Linear algebra/Exercise solve'],
      ['submit tax return', 'Tax return submit'],
    ],
  },
  {
    name: 'held-out: freelancer',
    tree: ['Clients/Acme/Logo design', 'Clients/Globex', 'Admin/Invoices', 'Music/Guitar'],
    tags: { 'Clients/Globex': ['GBX'] },
    cases: [
      ['design logo for Acme', 'clients/acme/logo-design', 'auto'],
      ['design banner for acme', 'clients/acme/banner-design', 'ask'],
      ['design logo for GBX', 'clients/globex/logo-design', 'ask'],
      ['send invoices', 'admin/invoices'],
      ['practice guitar for 30 min', 'music/guitar'],
      ['record guitar solo for YouTube video', 'music/guitar', 'offered'],
    ],
  },
  {
    name: 'held-out: student',
    tree: ['University/Physics/Lab report write', 'University/Math', 'Sport/Run'],
    learn: [['Solve problem set for LA', 'University/Math/Problem set solve']],
    cases: [
      ['write lab report for physics', 'university/physics/lab-report-write', 'auto'],
      ['solve problem set for LA', 'university/math/problem-set-solve', 'auto'],
      ['read lecture notes for LA', 'university/math/lecture-note-read', 'ask'],
      ['go for a run tomorrow morning', 'sport/run', 'auto'],
      ['study math', 'university/math'],
      ['prepare for physics exam', 'university/physics', 'offered'],
    ],
  },
];

const slug = (p) => (typeof p === 'string' ? p.split('/') : p).map(Tree.norm).join('/');

function build(sc) {
  const s = Model.fresh();
  s.tree.children = [];
  for (const p of sc.tree) Tree.ensurePath(s.tree, p.split('/'));
  for (const [p, tags] of Object.entries(sc.tags || {})) {
    if (Cat.addTags) Cat.addTags(s, p.split('/'), tags);
    else Cat.learn(s, tags.join(' '), p.split('/'), 3);
  }
  for (const [title, p] of sc.learn || []) {
    Tree.ensurePath(s.tree, p.split('/'));
    Cat.learn(s, title, p.split('/'));
  }
  return s;
}

const cases = [...dev, ...heldout].flatMap((sc) =>
  sc.cases.map(([text, want, mode = 'first']) => [
    `${sc.name}: "${text}" → ${want} (${mode})`,
    { sc, text, want, mode },
  ]),
);

test.each(cases)('%s', (_, { sc, text, want, mode }) => {
  const r = Analyze.analyzeLocal(text, build(sc), { now: new Date(2026, 11, 22, 10, 0) });
  const d = r.drafts[0] || { suggestions: [] };
  const sugs = d.suggestions.map((x) => slug(x.path));
  const hit = mode === 'offered' ? sugs.includes(slug(want)) : sugs[0] === slug(want);
  const filed = (mode !== 'auto' && mode !== 'ask') || d.catMode === mode;
  const got = `got ${d.catMode} [${d.suggestions.map((x) => x.path.join('/')).join(' | ')}]`;
  expect(r.drafts.length === 1 && hit && filed, got).toBe(true);
});
