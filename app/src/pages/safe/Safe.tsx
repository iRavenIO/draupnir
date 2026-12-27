// The safe: a home, three fixed places on the person's own space, and the sections that an owner
// defines, which the home shows in place of "notes" and "files".
import { useParams } from 'react-router';

import { NotFound } from '../Placeholder';
import { Browse, type Section } from './Browse';
import { SafeHome } from './SafeHome';
import { SectionPage } from './SectionPage';

const sections: Record<string, Section> = {
  notes: { title: 'safe.home.notes', kind: 'note', trash: false },
  files: { title: 'safe.home.all', trash: false },
  trash: { title: 'safe.home.trash', trash: true },
};

export function Safe() {
  const { section, item } = useParams();
  if (section === undefined) return <SafeHome />;
  const found = Object.hasOwn(sections, section) ? sections[section] : undefined;
  if (found && item === undefined) return <Browse key={section} section={found} />;
  // The id of a section of the owner; anything else is no address.
  if (!/^viw_[A-Za-z0-9_-]+$/.test(section)) return <NotFound />;
  if (item !== undefined && !/^[A-Za-z0-9_-]+$/.test(item)) return <NotFound />;
  return <SectionPage key={section} id={section} />;
}
