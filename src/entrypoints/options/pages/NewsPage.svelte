<script lang="ts">
  import { t } from '@/lib/i18n';
  import { allNews, type NewsCatalog } from '@/lib/news';
  import { isFirefox } from '@/lib/platform';
  import { devNewsSamplesSetting } from '@/lib/settings';
  import { newsCatalog } from '../../tree/news-notice';
  import NewsList from '../../tree/NewsList.svelte';
  import { openHelp } from '../open-help';

  /**
   * The page "What is new" (decision 0020): every milestone's news, newest first, for this
   * browser, with links into the help. It only reads the texts: the line after an update and
   * what it has not shown yet stay as they are.
   */
  let catalog = $state<NewsCatalog>(t.news.milestones);
  // The developer menu's sample news, switched on the page next to this one: read again.
  const read = () => void newsCatalog(devNewsSamplesSetting).then((now) => (catalog = now));
  read();
  $effect(() => devNewsSamplesSetting.watch(read));

  const everyNews = $derived(allNews(catalog, isFirefox ? 'firefox' : 'chrome'));
</script>

<p class="intro">{t.options.newsIntro}</p>
{#if everyNews.length > 0}
  <div class="news" data-no-search>
    <NewsList
      milestones={everyNews}
      onHelp={(part) => void openHelp(part)}
      headings="always"
      level={3}
    />
  </div>
{:else}
  <p>{t.news.nothingYet}</p>
{/if}

<style>
  .intro {
    margin: 0 0 0.8rem;
  }

  .news {
    overflow-wrap: break-word;
  }

  .news :global(.help-link) {
    color: var(--accent);
  }
</style>
