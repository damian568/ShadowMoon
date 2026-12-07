import { isExactName, isSameName, isSameTitle, normalizeTitle } from '../utils/sameTitle';

describe('normalizeTitle', () => {
  it('ignores case, accents, punctuation and spacing', () => {
    expect(normalizeTitle('  Wireless-Onahole!  ')).toBe('wireless onahole');
    expect(normalizeTitle('Café  Noir')).toBe('cafe noir');
    expect(normalizeTitle('Tom & Jerry')).toBe('tom and jerry');
  });
  it('drops tags in brackets that sites add', () => {
    expect(normalizeTitle('Secret Class (Uncensored)')).toBe('secret class');
    expect(normalizeTitle('Secret Class [Raw]')).toBe('secret class');
  });
  it('keeps non-latin titles', () => {
    expect(normalizeTitle('나 혼자 레벨업')).toBe('나 혼자 레벨업');
  });
  it('is empty for nothing useful', () => {
    expect(normalizeTitle('!!!')).toBe('');
    expect(normalizeTitle('')).toBe('');
  });
});

describe('isSameName', () => {
  it('accepts the same title spelled a little differently', () => {
    expect(isSameName('Wireless Onahole', 'wireless-onahole')).toBe(true);
    expect(isSameName('Secret Class', 'Secret Class (Uncensored)')).toBe(true);
    expect(isSameName('The Hole is Open', 'The Hole Is Open!')).toBe(true);
  });
  it('accepts a title that only has a small extra part', () => {
    expect(isSameName('Hole of Betrayal Hundred Love', 'Hole of Betrayal Hundred Love Confessions')).toBe(true);
  });
  it('does not accept a different series that shares some words', () => {
    expect(isSameName('Secret Class', 'Secret Class Two Brothers And A Teacher')).toBe(false);
    expect(isSameName('Solo Leveling', 'Solo Leveling Ragnarok')).toBe(false);
    expect(isSameName('Love', 'How to Make Love in a Fantasy World')).toBe(false); // too short to count
  });
  it('does not accept a season or a sequel as the same title', () => {
    expect(isSameName('Study Group', 'Study Group Season 2 Extended Edition')).toBe(false);
  });
  it('never matches empty names', () => {
    expect(isSameName('', '')).toBe(false);
    expect(isSameName('!!', '??')).toBe(false);
  });
});

describe('isSameTitle', () => {
  it('compares every name of one with every name of the other', () => {
    expect(isSameTitle(['Wireless Onahole', 'ワイヤレス'], ['Something else', 'wireless onahole'])).toBe(true);
    expect(isSameTitle(['A Title Here'], ['Another Title There'])).toBe(false);
  });
  it('ignores missing names', () => {
    expect(isSameTitle(['Secret Class', undefined], [null, 'Secret Class'])).toBe(true);
    expect(isSameTitle([undefined], [null])).toBe(false);
  });
});

describe('isExactName', () => {
  it('is true only when equal once tidied', () => {
    expect(isExactName('Secret Class (Uncensored)', 'secret class')).toBe(true);
    expect(isExactName('Secret Class', 'Secret Class 2')).toBe(false);
    expect(isExactName('!!', '!!')).toBe(false);
  });
});
