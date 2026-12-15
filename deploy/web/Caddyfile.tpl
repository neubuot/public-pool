{
%%ACME_EMAIL_LINE%%
}

# Suchmaschinen- und KI-Crawler: der Explorer hat praktisch unendlich viele Seiten, jede kostet eine Abfrage an
# die Nodes oder mempool.space (siehe auch robots.txt)
(no-crawlers) {
    @crawler header_regexp User-Agent (?i)(bot/|bot;|crawler|spider|externalagent|externalhit|scanner)
    respond @crawler "Der Explorer ist fuer Crawler gesperrt, siehe /robots.txt" 403
}

%%POOL_DOMAIN%% {
    # Ereignisstrom des Pools (Server-sent events): ungepuffert und unkomprimiert durchreichen
    handle /api/stats/events* {
        reverse_proxy pool:3334 {
            flush_interval -1
        }
    }

    handle /api/explorer/* {
        import no-crawlers
        encode zstd gzip
        reverse_proxy pool:3334
    }
    handle /explorer* {
        import no-crawlers
        encode zstd gzip
        root * /srv/ui
        rewrite * /index.html
        file_server
    }

    # Pool-API (NestJS, Präfix /api) im Docker-Netz
    handle /api/* {
        encode zstd gzip
        reverse_proxy pool:3334
    }

    # Teilen-Seite eines gefundenen Blocks mit Open-Graph-Vorschau (Chats zeigen das Bild), vom Pool gerendert
    handle /s/* {
        rewrite * /api{uri}
        reverse_proxy pool:3334
    }

    # Rechtstexte (statische Seiten aus web/legal, per Volume ohne Neubau änderbar)
    handle /impressum {
        rewrite * /legal/impressum.html
        root * /srv/ui
        file_server
    }
    handle /datenschutz {
        rewrite * /legal/datenschutz.html
        root * /srv/ui
        file_server
    }
    handle /nutzungsbedingungen {
        rewrite * /legal/nutzungsbedingungen.html
        root * /srv/ui
        file_server
    }

    # Dashboard (Single-Page-App): gebaute Dateien, alles andere auf index.html
    handle {
        encode zstd gzip
        root * /srv/ui
        try_files {path} /index.html
        file_server
    }

    # gebaute Assets tragen einen Hash im Namen, index.html und config.js müssen frisch bleiben
    @assets path /assets/*
    header @assets Cache-Control "public, max-age=31536000, immutable"
    @fresh path / /index.html /config.js /sw.js /manifest.json /offline.html
    header @fresh Cache-Control "no-cache"

    header {
        -Server
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
    }

    log {
        output stdout
        format console
    }
}
