// api/proxy.js

export default async function handler(req, res) {
    // Vercel serverless functions handle CORS automatically, but we set headers just in case
    res.setHeader('Access-Control-Allow-Credentials', true);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const query = req.query.q;
    if (!query) {
        return res.status(400).json({ error: "Query is required" });
    }

    const results = { sources: [], synthesis: [] };
    const q = encodeURIComponent(query);
    const lowerQ = query.toLowerCase().trim();

    // Helper function to safely fetch without crashing the whole process
    const safeFetch = async (url) => {
        try {
            const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Node.js' } });
            if (!response.ok) return null;
            return await response.json();
        } catch (error) {
            return null;
        }
    };

    // Helper to strip HTML tags for clean text synthesis
    const cleanHTML = (str) => {
        if (!str) return "";
        return str.replace(/(<([^>]+)>)/gi, "");
    };

    try {
        // Fetch all APIs concurrently on the server side
        const [ddgRes, searxngRes, wikiRes, tvRes, bookRes, dictRes, animeRes, countryRes, pokeRes] = await Promise.all([
            safeFetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1`),
            safeFetch(`https://searx.be/search?q=${q}&format=json&language=en`),
            safeFetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&prop=info&inprop=url&utf8=&format=json&origin=*&srlimit=2&srsearch=${q}`),
            safeFetch(`https://api.tvmaze.com/search/shows?q=${q}`),
            safeFetch(`https://openlibrary.org/search.json?q=${q}&limit=2`),
            safeFetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${q}`),
            safeFetch(`https://api.jikan.moe/v4/anime?q=${q}&limit=1`),
            safeFetch(`https://restcountries.com/v3.1/name/${q}`),
            safeFetch(`https://pokeapi.co/api/v2/pokemon/${lowerQ}`)
        ]);

        // --- Synthesis Logic (Moved from Frontend to Backend) ---
        if (ddgRes && ddgRes.AbstractText) {
            results.sources.push({ type: 'Instant', title: ddgRes.Heading || 'DuckDuckGo', url: 'duckduckgo.com', fullUrl: ddgRes.AbstractURL, badgeClass: 'badge-search' });
            results.synthesis.push(`<strong>Instant Answer:</strong> ${ddgRes.AbstractText}`);
        }

        if (searxngRes && searxngRes.results && searxngRes.results.length > 0) {
            const topResults = searxngRes.results.slice(0, 2);
            topResults.forEach((res, index) => {
                if(res.title && res.content) {
                    try {
                        const domain = new URL(res.url).hostname.replace('www.', '');
                        results.sources.push({ type: 'Web', title: res.title, url: domain, fullUrl: res.url, badgeClass: 'badge-web' });
                        results.synthesis.push(`<strong>Web Result ${index + 1}:</strong> <a href="${res.url}" target="_blank">${res.title}</a> - ${cleanHTML(res.content)}`);
                    } catch(e) {}
                }
            });
        }

        if (dictRes && Array.isArray(dictRes) && dictRes.length > 0) {
            const entry = dictRes[0];
            results.sources.push({ type: 'Dict', title: entry.word, url: 'dictionaryapi.dev', fullUrl: '#', badgeClass: 'badge-dict' });
            const def = entry.meanings[0]?.definitions[0]?.definition || "Definition found.";
            results.synthesis.push(`<strong>Linguistics:</strong> Defined as "${def}"`);
        }

        if (wikiRes && wikiRes.query && wikiRes.query.search.length > 0) {
            const item = wikiRes.query.search[0];
            results.sources.push({ type: 'Wiki', title: item.title, url: `wikipedia.org/wiki/${item.title.replace(/ /g, '_')}`, fullUrl: `https://en.wikipedia.org/wiki/${item.title.replace(/ /g, '_')}`, badgeClass: 'badge-wiki' });
            if (!ddgRes || !ddgRes.AbstractText) {
                results.synthesis.push(`<strong>General Knowledge:</strong> ${cleanHTML(item.snippet)}...`);
            }
        }

        if (countryRes && Array.isArray(countryRes) && countryRes.length > 0) {
            const country = countryRes[0];
            results.sources.push({ type: 'Geo', title: country.name.common, url: 'restcountries.com', fullUrl: country.maps?.googleMaps || '#', badgeClass: 'badge-geo' });
            results.synthesis.push(`<strong>Geography:</strong> ${country.name.common} is located in ${country.region}. Its capital is ${country.capital ? country.capital[0] : 'unknown'} and has a population of approximately ${country.population.toLocaleString()}.`);
        }

        if (tvRes && tvRes.length > 0) {
            const show = tvRes[0].show;
            results.sources.push({ type: 'Media', title: show.name, url: show.url ? show.url.replace('https://', '') : 'tvmaze.com', fullUrl: show.url || '#', badgeClass: 'badge-media' });
            let summary = show.summary ? cleanHTML(show.summary).substring(0, 150) : 'No synopsis available.';
            results.synthesis.push(`<strong>Television Context:</strong> "${show.name}" is a recognized title in media. ${summary}...`);
        }

        if (animeRes && animeRes.data && animeRes.data.length > 0) {
            const anime = animeRes.data[0];
            results.sources.push({ type: 'Anime', title: anime.title, url: 'myanimelist.net', fullUrl: anime.url, badgeClass: 'badge-anime' });
            results.synthesis.push(`<strong>Anime & Manga:</strong> "${anime.title}" (${anime.year || 'N/A'}) is a known property. Score: ${anime.score || 'N/A'}/10.`);
        }

        if (bookRes && bookRes.docs && bookRes.docs.length > 0) {
            const book = bookRes.docs[0];
            results.sources.push({ type: 'Lit', title: book.title, url: `openlibrary.org${book.key}`, fullUrl: `https://openlibrary.org${book.key}`, badgeClass: 'badge-lit' });
            const author = book.author_name ? book.author_name[0] : 'Unknown Author';
            results.synthesis.push(`<strong>Literature Context:</strong> A prominent literary work titled "${book.title}" was authored by ${author}.`);
        }

        if (pokeRes && pokeRes.name) {
            results.sources.push({ type: 'Gaming', title: pokeRes.name.toUpperCase(), url: 'pokeapi.co', fullUrl: `https://pokeapi.co/api/v2/pokemon/${pokeRes.name}`, badgeClass: 'badge-poke' });
            const types = pokeRes.types.map(t => t.type.name).join(', ');
            results.synthesis.push(`<strong>Gaming Context:</strong> Identified as a ${types}-type Pokémon. Base experience: ${pokeRes.base_experience}.`);
        }

        if (results.sources.length === 0) {
            return res.status(200).json({ sources: [], answer: "I queried multiple global web nodes and databases but could not find verified information matching that exact query. Please try broadening your search." });
        }

        const combinedAnswer = `Aggregated insights for "<strong>${query}</strong>":<br><br>` + results.synthesis.join('<br><br>');
        
        // Send successful compiled data back to your frontend
        return res.status(200).json({ sources: results.sources, answer: combinedAnswer });

    } catch (error) {
        return res.status(500).json({ sources: [], answer: "Critical error connecting to the aggregation nodes." });
    }
}