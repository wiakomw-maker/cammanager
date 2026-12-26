# Lokalne środowisko Windows

W katalogu C:\Projects\CAM-Manager uruchom Docker Desktop z silnikiem Linux i wykonaj w PowerShell:

```powershell
.\scripts\dev.ps1 config
.\scripts\dev.ps1 start
.\scripts\dev.ps1 test
.\scripts\dev.ps1 status
.\scripts\dev.ps1 stop
```

Skrypt korzysta z lokalnego potoku Windows dockerDesktopLinuxEngine, oddzielnego projektu Compose cam-manager-dev i samodzielnego pliku docker-compose.dev.yml. Przy pierwszym wywołaniu generuje hasło i klucz Fernet w ignorowanym pliku .env.dev. Zachowaj go przy ponownych uruchomieniach. Nie definiuj CAM_DEV_DB_PASSWORD ani CAM_DEV_KEY w środowisku powłoki. PostgreSQL 17 przechowuje dane w wolumenie projektu, dostępnym przez wewnętrzną sieć Compose. Polecenie stop zachowuje wolumen.

Frontend działa pod http://127.0.0.1:5173, backend pod http://127.0.0.1:8000, a Swagger pod http://127.0.0.1:8000/docs. Start wykonuje migracje na bazie cam_dev. Uvicorn obserwuje backend/app, a Vite frontend/src. Po zmianie zależności wykonaj ponownie start. Test sprawdza gotowość PostgreSQL, bieżącą rewizję Alembic, trasy katalogu, proxy Vite i kompilację frontendu. Używaj syntetycznych rekordów. Dane produkcyjne wymagają oddzielnej zgody.

### Logowanie do panelu lokalnego

Uruchom w katalogu projektu `.\scripts\dev.ps1 login`. Skrypt skopiuje do schowka hasło lokalnego konta admin. Wejdź na http://127.0.0.1:5173 i wklej hasło w oknie logowania przeglądarki. Swagger na porcie 8000 może poprosić o te same dane. Konto służy wyłącznie do lokalnego środowiska deweloperskiego. Nginx chroni oba opublikowane porty, a aplikacja i PostgreSQL korzystają z sieci wewnętrznej Compose.

### Konta rejestratorów

W widoku **Użytkownicy → Konta i uprawnienia** wybierz nazwę użytkownika, aby pobrać z urządzenia aktualne prawa podglądu i odtwarzania dla każdego kanału. Kolumny lokalne dotyczą obsługi przy rejestratorze, a zdalne połączeń przez sieć. Kanały raportowane przez urządzenie poza katalogiem kamer pozostają widoczne pod numerem.

W zakładkach **Utwórz konto** i **Zmień hasło** podaj login, nowe hasło i zaznacz urządzenia. Panel pokazuje wynik osobno dla każdego rejestratora. Istniejące konto można też wybrać z listy przyciskiem **Zmień hasło**. Udana zmiana hasła konta używanego do integracji aktualizuje również jego zaszyfrowane poświadczenie w bazie panelu. Jeśli urządzenie nie potwierdzi zapisu, sprawdź stan tego konta przed ponowieniem operacji.

### Edycja dostępu do kamer

W **Użytkownicy → Edytuj uprawnienia** wybierz użytkownika, dostęp zdalny lub lokalny oraz urządzenia. Panel odczyta bieżące prawa osobno dla każdego rejestratora. Zaznacz lub odznacz podgląd i odtwarzanie przy konkretnych kanałach. Kliknij **Podsumuj zmiany**, sprawdź listę nadań i odebrań, a następnie zapisz. Wynik przy każdym urządzeniu pochodzi z ponownego odczytu. Po konflikcie lub niepotwierdzonym zapisie użyj przycisku **Wczytaj ponownie**.

### Katalog kamer

Przycisk **Zmień nazwę** w tabeli kamer odczytuje bieżącą nazwę OSD z fizycznej kamery. **Zapisz** aktualizuje nazwę wejścia, włącza wyświetlanie nazwy i odczytuje wynik. **Zapisz i następna** przechodzi do następnego kanału tego samego rejestratora. Po przepięciu urządzenia zsynchronizuj kanały. Jeśli kamera lub jej nazwa zmieni się między otwarciem formularza a zapisem, wczytaj dane ponownie. Dla kamery za rejestratorem panel wymaga dostępu sieciowego do jej API i zgodnych danych logowania. Kliknięcie nagłówka kolumny danych zmienia kolejność sortowania. Migawki są pobierane na żądanie z rejestratora. Panel obsługuje również urządzenia, które zwracają JPEG przez StreamingProxy.

### Usunięcie kamery z rejestratora

Synchronizacja porównuje katalog jednego rejestratora z listą skonfigurowanych wejść ISAPI. Nieobecny kanał jest oznaczany jako usunięty i znika z listy kamer. Kanał skonfigurowany, lecz odłączony, pozostaje widoczny ze statusem offline. Błąd pobrania listy zachowuje ostatni katalog. Ponowne skonfigurowanie kanału przywraca go na listę.

W lokalnym Docker Compose backend odczekuje 60 sekund między cyklami synchronizacji, a otwarta karta panelu odczytuje katalog co 15 sekund. Przyciskiem **Rejestratory → Synchronizuj kamery** można sprawdzić konkretny rejestrator od razu.

### Katalog jednej firmy

Rejestratory dodaje się bezpośrednio w zakładce **Rejestratory**. Kamera należy do rejestratora i zachowuje jego identyfikator oraz numer kanału. Migracja 20261226_0006 przenosi historyczne firmy, lokalizacje i powiązania do schematu cam_archive_0006 na potrzeby wycofania migracji. Panel korzysta z publicznego katalogu rejestratorów i kamer.

W zakładce **Kamery** filtry **Rejestrator** i **Status kamery** działają łącznie. Kliknięcie komórki danych w wierszu rejestratora otwiera jego kamery ze wszystkimi statusami. Przyciski w kolumnie **Akcje** wykonują swoje operacje w widoku rejestratorów.
W tabeli rejestratorów kliknięcie liczby w kolumnie **Kamery offline** lub **Kamery online** otwiera kamery danego rejestratora z odpowiednim filtrem statusu. Kamery o nieznanym statusie są widoczne na pełnej liście.
Na pulpicie kafelki **Kamery online** i **Kamery offline** otwierają odpowiednią listę ze wszystkich rejestratorów. Kafelek online jest zielony. Kafelek i liczniki offline są czerwone przy wartości większej od zera, a przy zerze mają neutralny kolor.
Kafelki **Rejestratory online** i **Rejestratory offline** otwierają listę rejestratorów z odpowiednim filtrem. Kafelek online jest zielony, a offline staje się czerwony, gdy co najmniej jeden rejestrator ma status offline.
Kafelki **Rejestratory** i **Kamery** na pulpicie otwierają pełną listę urządzeń danego typu i zerują wcześniejsze filtry tej listy.
W **Użytkownicy → Konta i uprawnienia** wybierz nazwę użytkownika, aby zobaczyć rejestratory z tym kontem oraz uprawnienia do kamer. Filtr rejestratora zawęża wyniki. Odznacz **Tylko kanały z potwierdzonym dostępem**, aby wyświetlić również odmowy i brak danych.
