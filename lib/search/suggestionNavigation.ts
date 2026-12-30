import { trackRecentSearchAdded, trackSearch, trackSelectItem, trackSelectProfile } from '@/lib/analytics';
import { classUrl } from '@/lib/classes/helpers';
import { startRouteProgress } from '@/lib/navigation/progress';
import { recordRecentSearch } from '@/lib/recentSearches';
import { getProfileUrl } from '@/lib/utils';
import type { SearchStyleOption, SuggestedClass, SuggestedProfile } from './suggest';

type ListName = 'home_search_autocomplete' | 'home_compact_autocomplete' |
  'home_mobile_autocomplete' | 'resultados_search_autocomplete';
type Select<T> = (option: T, currentQuery: string, listName: ListName) => void;
export interface SuggestionNavigation {
  goToStyle: Select<SearchStyleOption>;
  goToClass: Select<SuggestedClass>;
  goToProfile: Select<SuggestedProfile>;
}

export function suggestionNavigation(push: (href: string) => void): SuggestionNavigation {
  function visit(currentQuery: string, href: string, resultLabel: string, classStyle = '', classId = '') {
    const query = currentQuery.trim();
    if (query) {
      recordRecentSearch({ query, href, resultLabel });
      trackRecentSearchAdded({ query, classId, classStyle });
    }
    startRouteProgress();
    push(href);
  }

  return {
    goToStyle(style, query) {
      visit(query, `/clases?${new URLSearchParams({ style: style.name })}`, style.name, style.name);
    },
    goToClass(cls, query, listName) {
      const classStyle = cls.mainStyle?.name ?? '';
      trackSelectItem({ classId: cls.id, className: cls.title, classStyle,
        teacherId: cls.teacherId ?? 'external-organizer', listName });
      visit(query, classUrl(cls), cls.title, classStyle, cls.id);
    },
    goToProfile(profile, query, listName) {
      trackSelectProfile({ role: profile.role, profileId: profile.id, profileName: profile.name, listName });
      visit(query, getProfileUrl(profile), profile.name);
    },
  };
}

export function beginSearch(searchTerm: string, city = '') {
  if (searchTerm || city) trackSearch({ searchTerm, city });
  startRouteProgress();
}
