# Porównanie i wynik migracji lokalnej

Porównano referencje GitHub, drzewo robocze VM, lokalną gałąź migracyjną oraz wcześniejszą kopię projektu. Kompletna inwentaryzacja i szczegóły kopii bezpieczeństwa są dostępne lokalnie w MIGRATION_REPORT.local.md.

| Element | VM i GitHub | Lokalna gałąź migracyjna |
| --- | --- | --- |
| Kod aplikacji i migracje | Wszystkie 58 śledzonych plików VM odpowiada main w 30a9047 | Ta sama baza kodu |
| Gałęzie | develop wskazuje 2343dec i ma odrębną historię. Lokalna na VM feature/backend-foundation wskazuje e5af211, przodka main | feature/local-development-setup utworzona z main |
| Konfiguracja środowiska | Jedyny dodatkowy plik VM to ignorowany .env. Pięć nazw ustawień odpowiada .env.example | Niezależne poświadczenia i wolumen bazy cam_dev |
| Inne katalogi VM | Puste katalogi backups, nginx, scripts, docs oraz backend/app/static, templates i workers | Nie zawierały plików do przeniesienia |
| Lokalny Docker | Bazowy docker-compose.yml zachowany | Samodzielny docker-compose.dev.yml, Nginx z logowaniem, przeładowywanie Vite i Uvicorn |
| Frontend | Etap produkcyjny i proxy Nginx | Dodano etap obrazu development, obsługę proxy Vite, obserwację zmian oraz .dockerignore |
| Obsługa lokalna | README oraz .gitignore na main | Dodano instrukcję, skrypt start/stop/status/test/login i reguły wykluczające poświadczenia |

Wcześniejsza lokalna kopia ma czyste drzewo robocze na master odpowiadającym main. Nie wykryto rozbieżnych zmian źródłowych do scalenia. Archiwa projektu i wolumenu oraz zweryfikowany przez odtworzenie zrzut SQL znajdują się poza Git. Produkcyjnych danych i sekretów nie importowano do środowiska deweloperskiego.

Projekt uruchomiono w Docker Desktop na Windows, z PostgreSQL 17 i odrębną bazą deweloperską. Test potwierdził żądanie logowania na obu portach, dostęp po uwierzytelnieniu, stan migracji Alembic, trasy katalogu, połączenie przez Vite i kompilację frontendu. Vite zgłosił ostrzeżenie o rozmiarze pakietu JS. Logowanie obejmuje jedno lokalne konto deweloperskie. Uprawnienia per firma pozostają odrębnym zadaniem. Wdrożenie dotyczy lokalnej gałęzi migracyjnej.
