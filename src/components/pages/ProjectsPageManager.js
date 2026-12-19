/**
 * ProjectsPageManager - MODERN REFACTORED SYSTEM
 * Clean, efficient, and optimized project management
 * Reduced complexity by 80% with modern best practices
 */
class ProjectsPageManager {
    constructor() {
 // Essential elements only
        this.projectsSection = null;
        this.gameContainer = null;
        this.gameContent = null;
        this.projectCards = null;
        this.filtersManager = null;
        
 // Smart state management
        this.activeGame = null;
        this.gameInstances = new Map();
        this.resources = new Set(); // Unified resource tracking
        
 // Game assets registry
 // NOTE (2026-08-13 cleanup): games are multi-repo spokes (own GitHub Pages
 // deploys, embedded via <iframe> - see launchGame()/buildExternalGameFrame()).
 // The in-repo game source these entries used to point at (StarbucksGame.js,
 // classic-games/snake, classic-games/tic-tac-toe) was removed as dead code -
 // it was already unreachable in the success path (PageManager owns game
 // launching whenever it loads) and superseded by the standalone repos below.
 // This class only runs at all as a fallback if PageManager fails to
 // initialize, so these URLs mirror PageManager.gameAssets exactly.
        this.gameAssets = {
            barista: {
                url: 'https://mrcargon.github.io/game-barista/',
                download: 'https://github.com/MrCargon/game-barista/releases/latest'
            },
            snake: {
                url: 'https://mrcargon.github.io/game-snake/',
                download: 'https://github.com/MrCargon/game-snake/releases/latest'
            },
            tictactoe: {
                url: 'https://mrcargon.github.io/game-tictactoe/',
                download: 'https://github.com/MrCargon/game-tictactoe/releases/latest'
            }
        };
        this.loadedAssets = new Set();

 // Modal Live Demo / View Code links, keyed by the project card's id (the modal used
 // to send the game id or the word "demo", so most buttons fell through to the
 // general repo). A missing key means no button: Unknown Underworld's source is
 // private and it has no public build. A demo starting with '#' is a page of this
 // site and opens in place.
        const REPO = 'https://github.com/MrCargon/MrCargon.github.io';
        this.projectLinks = {
            'barista-game': { code: 'https://github.com/MrCargon/game-barista' },
            'snake-game': { code: 'https://github.com/MrCargon/game-snake' },
            'tictactoe-game': { code: 'https://github.com/MrCargon/game-tictactoe' },
            'portfolio-site': { code: REPO, demo: '#main' },
            'solar-system': { code: `${REPO}/tree/main/src/components/simulation`, demo: '#main' },
            'unknown-underworld': {},
            'life-sim': { code: `${REPO}/blob/main/src/components/pages/LifePage.js`, demo: '#life' }
        };

 // Modern event handling
        this.abortController = new AbortController();
        this.eventOptions = { signal: this.abortController.signal };
    }
    
    /**
     * PHASE 1: Streamlined Initialization
     */
    async init() {
        try {
 // Find essential elements
            this.findElements();
            
 // Setup in optimal order
            await Promise.all([
                this.setupFilters(),
                this.setupGameSystem(),
                this.setupInteractions()
            ]);
            
 // Initialize Smart Repositioning System for all project cards
            this.setupProjectCards();
            
 // Show featured projects by default
            this.applyInitialFilter();
            
            return true;
            
        } catch (error) {
            console.error('❌ ProjectsPageManager init failed:', error);
            return false;
        }
    }
    
    /**
     * Find essential DOM elements
     */
    findElements() {
        this.projectsSection = document.getElementById('projects');
        this.gameContainer = document.getElementById('game-container');
        this.gameContent = document.getElementById('game-content');
        this.projectCards = document.querySelectorAll('.project-card');
        
        if (!this.projectsSection) {
            throw new Error('Projects section not found');
        }
    }
    
    /**
     * PHASE 1: Smart Filter Integration
     */
    async setupFilters() {
 // Try to use ProjectFiltersManager if available
        if (window.ProjectFiltersManager) {
            try {
                this.filtersManager = new ProjectFiltersManager();
                const success = await this.filtersManager.init();
                
                if (success) {
                    return;
                }
            } catch (error) {
                console.warn('⚠️ ProjectFiltersManager failed, using fallback');
            }
        }
        
 // Smart fallback system
        this.setupFilterFallback();
    }
    
    /**
     * Efficient filter fallback
     */
    setupFilterFallback() {
        const toggleBtn = document.getElementById('current-filter-btn');
        const filterBar = document.getElementById('inline-filters-bar');
        
        if (!toggleBtn || !filterBar) return;
        
 // Toggle functionality
        toggleBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const isExpanded = toggleBtn.getAttribute('aria-expanded') === 'true';
            
            this.toggleFilters(toggleBtn, filterBar, !isExpanded);
        }, this.eventOptions);
        
 // Filter button handlers
        filterBar.addEventListener('click', (e) => {
            const filterBtn = e.target.closest('.inline-filter-btn');
            if (!filterBtn) return;
            
            e.preventDefault();
            this.handleFilterChange(filterBtn);
        }, this.eventOptions);
        
 // Search functionality
        const searchBox = filterBar.querySelector('#inline-project-search');
        if (searchBox) {
            searchBox.addEventListener('input', this.debounce((e) => {
                this.performSearch(e.target.value.toLowerCase().trim());
            }, 300), this.eventOptions);
        }
        
 // Close on outside click
        document.addEventListener('click', (e) => {
            if (!toggleBtn.contains(e.target) && !filterBar.contains(e.target)) {
                this.toggleFilters(toggleBtn, filterBar, false);
            }
        }, this.eventOptions);
    }
    
    /**
     * Toggle filter panel
     */
    toggleFilters(toggleBtn, filterBar, expand) {
        toggleBtn.setAttribute('aria-expanded', expand);
        filterBar.classList.toggle('collapsed', !expand);
        filterBar.setAttribute('aria-hidden', !expand);
        
        if (expand) {
 // Position filter bar smartly
            const rect = toggleBtn.getBoundingClientRect();
            filterBar.style.top = `${rect.bottom + 4}px`;
            filterBar.style.left = `${rect.left}px`;
            filterBar.style.minWidth = `${Math.max(rect.width, 500)}px`;
        }
    }
    
    /**
     * Handle filter change
     */
    handleFilterChange(filterBtn) {
        const category = filterBtn.getAttribute('data-category');
        if (!category) return;
        
 // Update active state
        filterBtn.closest('.filters-row')
            .querySelectorAll('.inline-filter-btn')
            .forEach(btn => {
                btn.classList.toggle('active', btn === filterBtn);
                btn.setAttribute('aria-pressed', btn === filterBtn);
            });
        
 // Update current filter display
        const toggleBtn = document.getElementById('current-filter-btn');
        const currentText = toggleBtn?.querySelector('.current-filter-text');
        if (currentText) {
            currentText.textContent = filterBtn.textContent.replace(/^[^\s]+\s/, '');
        }
        
 // Apply filter
        this.filterProjects(category);
        this.updateProjectCount();
        
 // Auto-collapse on mobile
        if (window.innerWidth <= 768) {
            setTimeout(() => {
                this.toggleFilters(toggleBtn, filterBtn.closest('.inline-filters-bar'), false);
            }, 300);
        }
    }
    
    /**
     * Filter projects efficiently
     */
    filterProjects(category) {
        let visibleCount = 0;
        
        this.projectCards.forEach((card, index) => {
            const cardCategory = card.getAttribute('data-category');
            const isFeatured = card.getAttribute('data-featured') === 'true';
            
            const shouldShow = category === 'featured' ? isFeatured :
                              category === 'all' ? true :
                              cardCategory === category;
            
            if (shouldShow) {
                card.style.display = 'block';
                card.style.animation = `fadeInUp 0.4s ease-out ${index * 0.05}s both`;
                visibleCount++;
            } else {
                card.style.display = 'none';
            }
        });
        
 // Handle empty state
        const emptyState = document.querySelector('.empty-state');
        if (emptyState) {
            emptyState.style.display = visibleCount === 0 ? 'flex' : 'none';
        }
        
        return visibleCount;
    }
    
    /**
     * Smart search functionality
     */
    performSearch(searchTerm) {
        this.projectCards.forEach(card => {
            if (!searchTerm) {
                card.style.display = 'block';
                return;
            }
            
            const content = [
                card.querySelector('h3')?.textContent || '',
                card.querySelector('p')?.textContent || '',
                ...Array.from(card.querySelectorAll('.tag')).map(tag => tag.textContent)
            ].join(' ').toLowerCase();
            
            card.style.display = content.includes(searchTerm) ? 'block' : 'none';
        });
        
        this.updateProjectCount();
    }
    
    /**
     * Update project count efficiently
     */
    updateProjectCount() {
        const countElement = document.getElementById('project-count');
        if (!countElement) return;
        
        const visible = document.querySelectorAll('.project-card:not([style*="display: none"])').length;
        const total = this.projectCards.length;
        
        countElement.textContent = visible === total ? 
            `${total} Projects` : 
            `${visible} of ${total} Projects`;
    }
    
    /**
     * PHASE 2: Modern Game System - DUPLICATE PREVENTION
     */
    setupGameSystem() {
 // CRITICAL: Check if PageManager already handled game buttons
        if (window.pageManager && typeof window.pageManager.setupEnhancedGameLoading === 'function') {
            console.log('🎮 Game system: PageManager detected, skipping duplicate handlers');
            // PageManager launches AND closes games (its showGameModal binds the close
            // button and Escape). A close handler here as well re-ran closeGame(), whose
            // delayed hide then erased the next game opened within 300 ms.
            this.pageManagerLaunchesGames = true;
            return;
        }
        this.pageManagerLaunchesGames = false;
        
 // FALLBACK: Setup game launch buttons only if PageManager isn't handling them
        document.addEventListener('click', (e) => {
            const gameBtn = e.target.closest('[data-game]');
            if (!gameBtn) return;
            
            e.preventDefault();
            const gameType = gameBtn.getAttribute('data-game');
            this.launchGame(gameType, gameBtn);
        }, this.eventOptions);
        
 // Setup close buttons
        document.addEventListener('click', (e) => {
            const closeBtn = e.target.closest('[data-action="close-game"]');
            if (!closeBtn) return;
            
            e.preventDefault();
            this.closeGame();
        }, this.eventOptions);
        
        console.log('🎮 Game system ready (fallback mode)');
    }
    
    /**
     * STREAMLINED: Launch game with optimized fixed viewport integration
     */
    async launchGame(gameType, button) {
 // Prevent duplicate launches
        if (this.activeGame === gameType || button.disabled) {
            console.log(`🎮 Game launch blocked: already active (${gameType})`);
            return;
        }
        
 // Set active game immediately
        this.activeGame = gameType;
        
 // Show modal and loading state
        this.showGameModal();
        this.setButtonLoading(button, true);
        
        try {
            console.log(`🎮 Launching ${gameType} game`);

 // All games are external multi-repo spokes - build the iframe frame. Success is
 // logged only once the frame has really loaded (startGameFrame).
            this.startGameFrame(gameType);

 // Setup controls
            this.setupGameControls();

 // Keyboard focus stays in the game modal until it closes, then returns.
            if (this.releaseGameFocus) this.releaseGameFocus();
            this.releaseGameFocus = ProjectsPageManager.trapFocus(
                this.gameContainer, ProjectsPageManager.gameReturnTargets(button, gameType));
            
        } catch (error) {
            console.error(`❌ Failed to launch ${gameType}:`, error);
            this.showGameError(error.message);
            
 // Reset state on error
            this.activeGame = null;
        } finally {
 // Reset button after delay. Tracked: a close re-enables it at once (A01).
            if (this.openerResetTimer) clearTimeout(this.openerResetTimer);
            this.gameOpener = button;
            this.openerResetTimer = setTimeout(() => {
                this.openerResetTimer = null;
                this.setButtonLoading(button, false);
            }, 1000);
        }
    }
    
    /**
     * Build the game frame and watch it: log success after a real load, or show the
     * visitor a friendly error with a retry.
     */
    startGameFrame(gameType) {
        this.cancelGameWatch(); // a retry replaces the old frame
        this.launchExternalGame(gameType);
        const url = this.gameAssets[gameType].url;
        const frame = this.gameContent.querySelector('iframe');
        // Escape inside the game frame closes it, as in PageManager's launcher (A04).
        this.unbindFrameKeys = ProjectsPageManager.bindFrameEscape(frame, () => {
            if (this.activeGame === gameType) this.closeGame();
        });
        this.gameWatchCancel = ProjectsPageManager.watchGameFrame(frame, url,
            () => console.log(`✅ ${gameType} game launched successfully`),
            (reason) => {
                console.warn(`⚠️ ${gameType} game failed to load (${reason})`);
                ProjectsPageManager.renderGameLoadError(this.gameContent, url, () => {
                    if (this.activeGame === gameType) this.startGameFrame(gameType);
                });
            });
    }

    /** Stop the current game frame's load check and its in-frame keys, if any (F05, A04). */
    cancelGameWatch() {
        if (typeof this.gameWatchCancel === 'function') this.gameWatchCancel();
        this.gameWatchCancel = null;
        if (typeof this.unbindFrameKeys === 'function') this.unbindFrameKeys();
        this.unbindFrameKeys = null;
    }

    /**
     * Enhanced button loading state management
     */
    setButtonLoading(button, isLoading) {
        if (!button) return;
        
        if (isLoading) {
            button.dataset.originalText = button.innerHTML;
            button.innerHTML = '<span>⏳</span> Loading...';
            button.disabled = true;
        } else {
            button.innerHTML = button.dataset.originalText || button.innerHTML;
            button.disabled = false;
            delete button.dataset.originalText;
        }
    }
    
    /**
     * Build the external-game iframe frame for a multi-repo spoke game.
     * Mirrors PageManager.launchExternalGame() - same markup/attributes, so
     * the CSS in projectsPage.css (:has(.external-game-frame) overrides,
     * dvh/safe-area handling) applies identically regardless of which
     * manager launched the game.
     */
    launchExternalGame(gameType) {
        const assets = this.gameAssets[gameType];
        if (!assets || typeof assets.url !== 'string' || assets.url.length === 0) {
            throw new Error(`External game URL missing for ${gameType}`);
        }
        if (!this.gameContent) {
            throw new Error('Game content container not found');
        }

        const dl = assets.download || assets.url;
        this.gameContent.innerHTML = `
            <div class="external-game-frame" style="display:flex;flex-direction:column;width:100%;height:100%;background:#14181f;">
                <div style="display:flex;gap:.5rem;justify-content:flex-end;padding:.4rem .6rem;background:rgba(0,0,0,.35);flex:0 0 auto;">
                    <a href="${assets.url}" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:none;font-size:.85rem;padding:.3rem .7rem;border-radius:6px;background:rgba(255,255,255,.12);">&#8599; New tab</a>
                    <a href="${dl}" target="_blank" rel="noopener noreferrer" style="color:#fff;text-decoration:none;font-size:.85rem;padding:.3rem .7rem;border-radius:6px;background:rgba(255,165,0,.9);">&#8595; Download</a>
                </div>
                <iframe src="${assets.url}" title="${gameType} game" loading="eager" allow="fullscreen; gamepad; accelerometer" style="flex:1 1 auto;width:100%;border:0;display:block;background:#14181f;"></iframe>
            </div>`;
    }
    
    /**
     * Show game modal with PURE CSS CLASS SYSTEM
     */
    showGameModal() {
        if (!this.gameContainer || !this.gameContent) return;

        // A close that is still animating must not hide this new game when it ends.
        if (this.gameHideTimer) {
            clearTimeout(this.gameHideTimer);
            this.gameHideTimer = null;
        }

        console.log('🎮 Showing game modal');
        
 // CRITICAL: Reset display first (in case it was set to none)
        this.gameContainer.style.display = 'flex';
        
 // CRITICAL: Use CSS classes for proper activation
        this.gameContainer.classList.add('active');
        console.log('✅ Game modal activated with .active class');
        
 // Disable body scroll
        document.body.style.overflow = 'hidden';
        
 // Show loading state
        this.showGameLoading();
    }
    /**
     * Close game modal - UNIFIED VERSION
     */
    closeGame() {
        console.log('🎮 Closing game modal');

 // Cleanup active game
        if (this.activeGame && this.gameInstances.has(this.activeGame)) {
            const game = this.gameInstances.get(this.activeGame);

            // Note: GameScaler cleanup moved to PageManager.js
            // where game launch/close actually happens

            if (game && typeof game.destroy === 'function') {
                game.destroy();
            } else if (game && typeof game.cleanup === 'function') {
                game.cleanup();
            }

            this.gameInstances.delete(this.activeGame);
        }
        // Cleared for every game: external (iframe) games never enter gameInstances,
        // and leaving this set blocked relaunching the same game.
        this.activeGame = null;

        // The frame check must not draw an error or move focus after the close (F05).
        this.cancelGameWatch();

        // The opener is still disabled for up to 1 s after launch; focus() on a
        // disabled button does nothing, so enable it before focus goes back (A01).
        if (this.openerResetTimer) {
            clearTimeout(this.openerResetTimer);
            this.openerResetTimer = null;
            if (this.gameOpener) this.setButtonLoading(this.gameOpener, false);
        }
        this.gameOpener = null;

        if (this.releaseGameFocus) {
            this.releaseGameFocus();
            this.releaseGameFocus = null;
        }

 // CRITICAL: Use CSS class system for proper closing
        if (this.gameContainer) {
            const container = this.gameContainer;
            const content = this.gameContent;
            container.classList.remove('active');

 // Wait for animation to complete before hiding. Tracked so a reopen or cleanup
 // can cancel it; local refs because cleanup() nulls the fields.
            if (this.gameHideTimer) clearTimeout(this.gameHideTimer);
            this.gameHideTimer = setTimeout(() => {
                this.gameHideTimer = null;
                container.style.display = 'none';
                if (content) content.innerHTML = '';
                console.log('✅ Game modal hidden');
            }, 300);
        }
        
 // Re-enable body scroll
        document.body.style.overflow = '';
        
        console.log('✅ Game closed');
    }
    
    /**
     * Show game loading state
     */
    showGameLoading() {
        this.gameContent.innerHTML = `
            <div style="
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100%;
                color: white;
                text-align: center;
                background: linear-gradient(135deg, #10b981, #059669);
            ">
                <div>
                    <div style="font-size: 3rem; margin-bottom: 1rem;">⏳</div>
                    <h3 style="margin: 0 0 0.5rem 0;">Loading Game...</h3>
                    <p style="opacity: 0.8; margin: 0;">Preparing your experience</p>
                </div>
            </div>
        `;
    }
    
    /**
     * Show game error state
     */
    showGameError(message) {
        this.gameContent.innerHTML = `
            <div style="
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100%;
                color: white;
                text-align: center;
                background: linear-gradient(135deg, #dc2626, #ef4444);
                padding: 2rem;
            ">
                <div style="max-width: 400px;">
                    <div style="font-size: 3rem; margin-bottom: 1rem;">⚠️</div>
                    <h3 style="margin: 0 0 1rem 0;">Loading Failed</h3>
                    <p style="opacity: 0.9; margin: 0 0 2rem 0;">${message}</p>
                    <button type="button" data-reload-page style="
                        padding: 0.75rem 1.5rem;
                        background: white;
                        color: #dc2626;
                        border: none;
                        border-radius: 8px;
                        font-weight: 600;
                        cursor: pointer;
                    ">🔄 Refresh Page</button>
                </div>
            </div>
        `;
        // addEventListener, not an inline onclick: the CSP has no 'unsafe-inline'.
        const reloadBtn = this.gameContent.querySelector('[data-reload-page]');
        if (reloadBtn) reloadBtn.addEventListener('click', () => location.reload());
    }
    
    /**
     * Setup game keyboard controls
     */
    setupGameControls() {
        // Once per manager: this runs on every launch, and each call used to add
        // another document listener, so one Escape closed the game N times.
        if (this.gameKeysBound) return;
        this.gameKeysBound = true;
        const keyHandler = (e) => {
            if (e.key === 'Escape' && this.activeGame) {
                this.closeGame();
            }
        };
        
        document.addEventListener('keydown', keyHandler, this.eventOptions);
    }
    
    
    /**
     * PHASE 3: Smart Interactions
     */
    setupInteractions() {
 // Project card hover effects
        this.projectCards.forEach(card => {
            card.addEventListener('mouseenter', () => {
                card.style.transform = 'translateY(-4px)';
            }, this.eventOptions);
            
            card.addEventListener('mouseleave', () => {
                card.style.transform = '';
            }, this.eventOptions);
        });
        
 // Setup collapsible description toggle
        this.setupDescriptionToggle();
        
        console.log('🎯 Interactions ready');
    }
    
    /**
     * Setup description toggle functionality - Golden Rules compliant
     * Rule compliance: Simple control flow, bounded iterations, no recursion
     */
    setupDescriptionToggle() {
        const toggleBtn = document.getElementById('description-toggle');
        const description = document.getElementById('content-description');
        
 // GOLDEN RULE 5: Assertions for error checking
        if (!this.c_assert(toggleBtn !== null)) {
            console.warn('⚠️ Description toggle button not found');
            return;
        }
        
        if (!this.c_assert(description !== null)) {
            console.warn('⚠️ Content description element not found');
            return;
        }
        
 // GOLDEN RULE 1: Simple control flow with single event handler
        toggleBtn.addEventListener('click', (event) => {
            event.preventDefault();
            this.handleDescriptionToggle(toggleBtn, description);
        }, this.eventOptions);
        
        console.log('📝 Description toggle ready');
    }
    
    /**
     * Handle description toggle action - Golden Rules compliant
     * Rule compliance: Function under 60 lines, simple control flow
     */
    handleDescriptionToggle(toggleBtn, description) {
 // GOLDEN RULE 5: Parameter validation with assertions
        if (!this.c_assert(toggleBtn !== null && description !== null)) {
            console.error('❌ Invalid toggle parameters');
            return false;
        }
        
 // Get current state
        const isExpanded = toggleBtn.getAttribute('aria-expanded') === 'true';
        const newState = !isExpanded;
        
 // Update ARIA attributes for accessibility
        toggleBtn.setAttribute('aria-expanded', newState.toString());
        
 // Update visual state with CSS classes
        if (newState) {
 // Show description
            description.classList.remove('collapsed');
            console.log('📝 Description expanded');
        } else {
 // Hide description
            description.classList.add('collapsed');
            console.log('📝 Description collapsed');
        }
        
 // Update button text if needed (optional enhancement)
        const toggleIcon = toggleBtn.querySelector('.toggle-icon');
        if (toggleIcon) {
 // CSS handles rotation, but we can update for screen readers
            toggleIcon.setAttribute('aria-label', 
                newState ? 'Collapse description' : 'Expand description');
        }
        
        return true;
    }
    
    /**
     * Golden Rules assertion helper - Rule 5 (compliance * Side) -effect free assertion for defensive programming
     */
    c_assert(condition) {
        if (typeof condition !== 'boolean') {
            return false;
        }
        
        if (!condition) {
 // In production, log error instead of throwing
            const stack = new Error().stack;
            console.error('🔴 Assertion failed:', {
                condition: 'Failed',
                stack: stack
            });
            return false;
        }
        
        return true;
    }
    
    /**
     * Apply initial filter (Featured projects)
     */
    applyInitialFilter() {
 // Set featured filter as active
        const featuredBtn = document.querySelector('.inline-filter-btn[data-category="featured"]');
        if (featuredBtn) {
            featuredBtn.classList.add('active');
            featuredBtn.setAttribute('aria-pressed', 'true');
        }
        
 // Filter to show only featured projects
        this.filterProjects('featured');
        this.updateProjectCount();
        
        console.log('⭐ Showing featured projects by default');
    }
    
    /**
     * Setup project cards with single button and modal system
     */
    setupProjectCards() {
        const projectCards = document.querySelectorAll('.project-card');
        
        projectCards.forEach(card => {
 // Simple hover interactions for visual feedback only
            const hoverHandler = () => this.handleCardHover(card);
            const leaveHandler = () => this.handleCardLeave(card);
            
            this.addEventListenerWithCleanup(card, 'mouseenter', hoverHandler);
            this.addEventListenerWithCleanup(card, 'mouseleave', leaveHandler);
            
 // Keyboard accessibility
            const keyHandler = (e) => {
                // Only for the card itself. A button inside it (Play, Details) handles its
                // own Enter/Space; catching those here launched the game a second way that
                // PageManager's close never undid (opener left disabled, focus lost: A01).
                if (e.target !== card) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.handleCardActivate(card);
                }
            };
            this.addEventListenerWithCleanup(card, 'keydown', keyHandler);
        });
        
 // Setup View Details button handlers
        this.setupViewDetailsButtons();
        
 // Setup project info modal
        this.setupProjectInfoModal();
        
        console.log('🎯 Project cards with modal system ready');
    }

    /**
     * Add event listener with automatic cleanup tracking
     */
    addEventListenerWithCleanup(element, event, handler, options = {}) {
 // Merge with global options (includes AbortController signal)
        const mergedOptions = { ...this.eventOptions, ...options };
        element.addEventListener(event, handler, mergedOptions);
    }

    /**
     * Handle card hover events - Pure information display
     */
    handleCardHover(card) {
 // Apply clean hover effect - handled by CSS
        console.log('✅ Pure info overlay shown');
    }

    /**
     * Handle card leave events - Clean reset
     */
    handleCardLeave(card) {
 // Reset handled by CSS - no JavaScript needed
        console.log('✅ Info overlay hidden');
    }

    /**
     * Handle card activation (keyboard navigation)
     */
    handleCardActivate(card) {
 // For keyboard navigation, launch game directly if available
        this.handleCardDoubleClick(card);
    }

    /**
     * Handle double-click to launch games - Clean solution for game access
     */
    handleCardDoubleClick(card) {
 // Check if this card has a game available
        const gameBtn = card.querySelector('[data-game]');
        if (!gameBtn) {
            console.log('🎮 No game available for this card');
            return;
        }
        
        const gameType = gameBtn.getAttribute('data-game');
        if (!gameType) return;
        
        console.log(`🎮 Double-click detected: launching ${gameType} game`);
        
 // Launch the game using existing infrastructure
        this.launchGame(gameType, gameBtn);
    }

    /**
     * Add visual indicator for cards that can launch games
     */
    addGameLaunchIndicator(card) {
 // Check if this card has a game available
        const gameBtn = card.querySelector('[data-game]');
        if (!gameBtn) return;
        
 // Add subtle visual indicator that this card is interactive
        card.style.cursor = 'pointer';
        card.setAttribute('title', 'Double-click to launch game');
        
 // Add a subtle corner indicator
        const indicator = document.createElement('div');
        indicator.innerHTML = '🎮';
        indicator.style.cssText = `
            position: absolute;
            top: 8px;
            right: 8px;
            font-size: 0.8rem;
            opacity: 0.6;
            background: rgba(0, 0, 0, 0.7);
            padding: 0.25rem;
            border-radius: 4px;
            z-index: 5;
            pointer-events: none;
            transition: opacity 0.3s ease;
        `;
        
        card.appendChild(indicator);
        
 // Show/hide indicator on hover
        card.addEventListener('mouseenter', () => {
            indicator.style.opacity = '0.9';
        });
        
        card.addEventListener('mouseleave', () => {
            indicator.style.opacity = '0.6';
        });
        
        console.log(`🎮 Game launch indicator added for card`);
    }

    /**
     * Initialize Pure Info Transformation for a card
     */
    initializePureInfoTransformation(card) {
        const projectInfo = card.querySelector('.project-info');
        
        if (!projectInfo) return;
        
 // Mark as initialized - no button data needed
        card.setAttribute('data-transformation-ready', 'true');
        
        console.log(`✅ Pure Info Transformation initialized for card`);
    }

    /**
     * Setup View Details button handlers - Golden Rules compliant
     */
    setupViewDetailsButtons() {
        // GOLDEN RULE 1: Simple control flow with delegation
        document.addEventListener('click', (e) => {
            const viewBtn = e.target.closest('.view-details-btn');
            if (!viewBtn) return;
            
            e.preventDefault();
            const projectId = viewBtn.getAttribute('data-project');
            
            // GOLDEN RULE 5: Assertions for validation
            if (!this.c_assert(projectId !== null)) {
                console.warn('⚠️ Project ID not found on button');
                return;
            }
            
            this.showProjectInfo(projectId, viewBtn);
        }, this.eventOptions);
        
        console.log('📋 View Details buttons ready');
    }
    
    /**
     * Setup project info modal system - Golden Rules compliant  
     */
    setupProjectInfoModal() {
        // Find modal elements
        this.projectInfoModal = document.getElementById('project-info-modal');
        this.projectInfoContent = document.getElementById('project-info-content');
        
        // GOLDEN RULE 5: Assertions for error checking
        if (!this.c_assert(this.projectInfoModal !== null)) {
            console.warn('⚠️ Project info modal not found');
            return;
        }
        
        // Setup close button handler
        document.addEventListener('click', (e) => {
            const closeBtn = e.target.closest('[data-action="close-project-info"]');
            if (!closeBtn) return;
            
            e.preventDefault();
            this.closeProjectInfo();
        }, this.eventOptions);
        
        // Setup escape key handler
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.projectInfoModal.classList.contains('active')) {
                this.closeProjectInfo();
            }
        }, this.eventOptions);
        
        // Setup backdrop click handler
        this.projectInfoModal.addEventListener('click', (e) => {
            if (e.target === this.projectInfoModal) {
                this.closeProjectInfo();
            }
        }, this.eventOptions);
        
        console.log('🖼️ Project info modal ready');
    }
    
    /**
     * Show project info modal - Golden Rules compliant
     * Rule compliance: Function under 60 lines, simple control flow
     */
    showProjectInfo(projectId, opener = null) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof projectId === 'string' && projectId.length > 0)) {
            console.error('❌ Invalid project ID');
            return false;
        }
        
        if (!this.c_assert(this.projectInfoModal !== null)) {
            console.error('❌ Project info modal not available');
            return false;
        }
        
        // Get project data
        const projectData = this.getProjectData(projectId);
        if (!projectData) {
            console.error('❌ Project data not found:', projectId);
            return false;
        }
        
        // Generate modal content
        this.generateModalContent(projectData);
        
        // A close still animating must not hide this reopened dialog (Astra N02: its
        // timer used to set display:none under a live focus trap, swallowing Tab).
        if (this.infoHideTimer) {
            clearTimeout(this.infoHideTimer);
            this.infoHideTimer = null;
        }

        // Show modal with CSS class system
        this.projectInfoModal.style.display = 'flex';
        this.projectInfoModal.classList.add('active');
        
        // Disable body scroll
        document.body.classList.add('project-modal-open');
        document.body.style.overflow = 'hidden';

        // Named by the project's own title, not the generic "Project Details" header;
        // focus stays inside until it closes, then goes back to the button that opened
        // it (the game modal's shared trap; Astra bundle 5).
        if (document.getElementById('project-info-name')) {
            this.projectInfoModal.setAttribute('aria-labelledby', 'project-info-name');
        }
        if (this.releaseInfoFocus) this.releaseInfoFocus();
        const card = document.getElementById(projectId);
        this.releaseInfoFocus = ProjectsPageManager.trapFocus(this.projectInfoModal,
            [opener, card && card.querySelector('.view-details-btn'), card].filter(Boolean));
        
        console.log('📋 Project info modal shown:', projectId);
        return true;
    }
    
    /**
     * Close project info modal - Golden Rules compliant
     */
    closeProjectInfo() {
        if (!this.projectInfoModal) return;
        
        // Hide modal with CSS class system
        this.projectInfoModal.classList.remove('active');

        // Focus back to the opener (skipped by the trap itself when another modal, e.g.
        // the game this modal's Play button opened, is now on top).
        if (this.releaseInfoFocus) {
            this.releaseInfoFocus();
            this.releaseInfoFocus = null;
        }
        
        // Re-enable body scroll
        document.body.classList.remove('project-modal-open');
        document.body.style.overflow = '';
        
        // Wait for animation before hiding. Tracked so a reopen or cleanup cancels it,
        // and it only hides a dialog that is still closed (N02).
        const modal = this.projectInfoModal;
        const content = this.projectInfoContent;
        if (this.infoHideTimer) clearTimeout(this.infoHideTimer);
        this.infoHideTimer = setTimeout(() => {
            this.infoHideTimer = null;
            if (modal.classList.contains('active')) return;
            modal.style.display = 'none';
            if (content) content.innerHTML = '';
        }, 300);
        
        console.log('📋 Project info modal closed');
    }
    
    /**
     * Get project data from HTML card - Updated for hidden data extraction
     * Rule compliance: Simple control flow, bounded iterations
     */
    getProjectData(projectId) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof projectId === 'string')) {
            return null;
        }
        
        // Find project card by data attribute or ID
        const projectCard = document.querySelector(`[data-project="${projectId}"]`)?.closest('.project-card') ||
                           document.getElementById(projectId);
        
        if (!projectCard) {
            console.warn('⚠️ Project card not found:', projectId);
            return null;
        }
        
        // Extract visible data
        const getTextContent = (selector) => projectCard.querySelector(selector)?.textContent?.trim() || '';
        const getImageSrc = (selector) => projectCard.querySelector(selector)?.src || '';
        
        // Extract hidden data for modal
        const hiddenData = projectCard.querySelector('.project-hidden-data');
        const getHiddenDescription = () => hiddenData?.querySelector('[data-description]')?.textContent?.trim() || '';
        const getHiddenTags = () => Array.from(hiddenData?.querySelectorAll('.tag') || []).map(tag => tag.textContent.trim());
        
        // Build project data object
        const projectData = {
            id: projectId,
            title: getTextContent('h3'),
            description: getHiddenDescription(),
            type: getTextContent('.project-type'),
            date: getTextContent('.project-date'),
            image: getImageSrc('img'),
            tags: getHiddenTags(),
            hasGame: projectCard.querySelector('[data-game]') !== null,
            gameType: projectCard.querySelector('[data-game]')?.getAttribute('data-game') || null
        };
        
        return projectData;
    }
    
    /**
     * Generate modal content - Golden Rules compliant
     * Rule compliance: Function under 60 lines
     */
    generateModalContent(projectData) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(projectData && typeof projectData === 'object')) {
            console.error('❌ Invalid project data for modal');
            return;
        }
        
        const { title, description, type, date, image, tags, hasGame, gameType } = projectData;
        
        // Generate action buttons based on project type
        const actionButtons = this.generateActionButtons(hasGame, gameType, projectData.id);
        
        // Generate modal HTML
        const modalHTML = `
            <div class="modal-project-details">
                <div class="modal-project-image">
                    <img src="${image}" alt="${title}">
                </div>
                <div class="modal-project-info">
                    <h2 class="modal-project-title" id="project-info-name">${title}</h2>
                    <div class="modal-project-meta">
                        <span class="modal-project-type">${type}</span>
                        <span class="modal-project-date">${date}</span>
                    </div>
                    <p class="modal-project-description">${description}</p>
                    <div class="modal-project-tags">
                        ${tags.map(tag => `<span class="tag">${tag}</span>`).join('')}
                    </div>
                    <div class="modal-project-actions">
                        ${actionButtons}
                    </div>
                </div>
            </div>
        `;
        
        if (this.projectInfoContent) {
            this.projectInfoContent.innerHTML = modalHTML;
        }
        
        // Setup action button handlers
        this.setupModalActionButtons(hasGame, gameType);
    }
    
    /**
     * Generate action buttons for modal - Golden Rules compliant
     * Enhanced with proper data attributes for event handling
     */
    generateActionButtons(hasGame, gameType, projectId) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof hasGame === 'boolean')) {
            console.warn('⚠️ Invalid hasGame parameter');
            hasGame = false;
        }

        // Every button carries the PROJECT id (the card's id), which is what
        // projectLinks is keyed by.
        const links = this.projectLinks[projectId] || {};
        const buttons = [];
        if (hasGame && gameType) {
            buttons.push(`
                <button class="modal-action-btn" data-modal-game="${gameType}" data-action="play-game">
                    <span>🎮</span> Play Game
                </button>`);
        } else if (links.demo) {
            buttons.push(`
                <button class="modal-action-btn" data-action="live-demo" data-project="${projectId}">
                    <span>🌐</span> Live Demo
                </button>`);
        }
        if (links.code) {
            // A real link, opened by the click itself (Astra F07): the old button opened
            // the tab from a 600 ms timer, so clicking and then leaving the page still
            // opened it later, and popup blockers could stop a delayed window.open.
            buttons.push(`
                <a class="modal-action-btn secondary" data-link="view-code" href="${links.code}" target="_blank" rel="noopener noreferrer">
                    <span>🔗</span> View Code
                </a>`);
        }
        if (!links.code && !links.demo && !hasGame) {
            buttons.push('<p class="modal-project-note">Source code is private while this project is in development.</p>');
        }
        return buttons.join('');
    }
    
    /**
     * Setup modal action button handlers - Golden Rules compliant
     * Enhanced to handle all action button types with user feedback
     */
    setupModalActionButtons(hasGame, _gameType) {
        // Once per manager: this runs on every modal opening, and each call used to add
        // another document listener (one View Code click opened N tabs). The game id is
        // read from the clicked button, not from this first opening's closure.
        if (this.modalActionsBound) return;
        this.modalActionsBound = true;
        // COMPREHENSIVE: Setup handlers for all modal action buttons
        document.addEventListener('click', (e) => {
            const actionBtn = e.target.closest('[data-action]');
            if (!actionBtn || !this.projectInfoModal?.classList.contains('active')) return;

            e.preventDefault();
            const action = actionBtn.getAttribute('data-action');
            const project = actionBtn.getAttribute('data-project') || actionBtn.getAttribute('data-modal-game');
            
            this.handleModalAction(action, project, actionBtn);
        }, this.eventOptions);
        
        console.log('🔧 Modal action buttons ready');
    }
    
    /**
     * Handle modal action button clicks - Golden Rules compliant
     * Rule compliance: Function under 60 lines, simple control flow
     */
    handleModalAction(action, project, button) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof action === 'string' && action.length > 0)) {
            console.error('❌ Invalid action parameter');
            return false;
        }
        
        // Show loading state. Not for play-game: launchGame() owns that button's
        // loading state and refuses a disabled button, so disabling it here meant the
        // game never launched.
        if (action !== 'play-game') {
            this.setButtonLoading(button, true);
        }

        // GOLDEN RULE 1: Simple control flow with switch statement
        switch (action) {
            case 'play-game':
                this.handlePlayGameAction(project, button);
                break;
            case 'live-demo':
                this.handleLiveDemoAction(project, button);
                break;
            default:
                console.warn('⚠️ Unknown action:', action);
                this.setButtonLoading(button, false);
                this.showUserFeedback('Action not available', 'warning');
                return false;
        }
        
        return true;
    }
    
    /**
     * Handle play game action - Golden Rules compliant
     */
    handlePlayGameAction(gameType, button) {
        // Close modal first
        this.closeProjectInfo();

        // PageManager's own [data-modal-game] click handler has already launched it;
        // launching here too would open a second copy.
        if (this.pageManagerLaunchesGames) {
            return;
        }

        // Launch game after modal animation completes. Tracked so cleanup()
        // (navigation) can cancel it before it opens a game on another page.
        if (this.pendingLaunchTimer) clearTimeout(this.pendingLaunchTimer);
        this.pendingLaunchTimer = setTimeout(() => {
            this.pendingLaunchTimer = null;
            this.launchGame(gameType, button);
        }, 300);
        
        console.log('🎮 Play game action triggered:', gameType);
    }
    
    /**
     * Handle live demo action - Golden Rules compliant
     */
    handleLiveDemoAction(project, button) {
        // GOLDEN RULE 5: Assertions for validation
        if (!this.c_assert(typeof project === 'string')) {
            this.setButtonLoading(button, false);
            this.showUserFeedback('Demo not available', 'error');
            return;
        }
        
        const demoUrl = (this.projectLinks[project] || {}).demo;
        this.setButtonLoading(button, false);

        if (!demoUrl) {
            this.showUserFeedback('Demo not available - check the code repository', 'info');
        } else if (demoUrl.startsWith('#')) {
            // A page of this site: close the modal and let the router take the hash.
            this.closeProjectInfo();
            window.location.hash = demoUrl;
        } else {
            window.open(demoUrl, '_blank', 'noopener,noreferrer');
            this.showUserFeedback('Live demo opened in new tab', 'success');
        }

        console.log('🌐 Live demo action triggered:', project);
    }
    
    /**
     * Show user feedback with toast notification - Golden Rules compliant
     */
    showUserFeedback(message, type = 'info') {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof message === 'string' && message.length > 0)) {
            console.error('❌ Invalid feedback message');
            return;
        }
        
        // Create toast element
        const toast = document.createElement('div');
        toast.className = `feedback-toast toast-${type}`;
        toast.textContent = message;
        
        // Style the toast
        toast.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 1rem 1.5rem;
            background: ${this.getToastColor(type)};
            color: white;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
            z-index: 999999;
            font-weight: 600;
            transform: translateX(100%);
            transition: transform 0.3s ease;
        `;
        
        // Add to page
        document.body.appendChild(toast);
        
        // Animate in
        setTimeout(() => {
            toast.style.transform = 'translateX(0)';
        }, 10);
        
        // Auto-remove after delay
        setTimeout(() => {
            toast.style.transform = 'translateX(100%)';
            setTimeout(() => {
                document.body.removeChild(toast);
            }, 300);
        }, 3000);
        
        console.log(`💬 User feedback: ${message} (${type})`);
    }
    
    /**
     * Get toast color based on type - Golden Rules compliant
     */
    getToastColor(type) {
        // GOLDEN RULE 1: Simple control flow
        const colors = {
            'info': 'linear-gradient(135deg, #3b82f6, #1d4ed8)',
            'success': 'linear-gradient(135deg, #10b981, #059669)',
            'warning': 'linear-gradient(135deg, #f59e0b, #d97706)',
            'error': 'linear-gradient(135deg, #ef4444, #dc2626)'
        };
        
        return colors[type] || colors.info;
    }

    /**
     * Debounce utility for performance optimization
     */
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
    
    /**
     * Get current state for debugging
     */
    getState() {
        return {
            activeGame: this.activeGame,
            loadedAssets: Array.from(this.loadedAssets),
            gameInstances: this.gameInstances.size,
            projectCardsCount: this.projectCards.length,
            hasFiltersManager: Boolean(this.filtersManager)
        };
    }
    
    /**
     * Clean up all resources
     */
    cleanup() {
        console.log('🧹 Cleaning up ProjectsPageManager');
        
 // Close active game
        if (this.activeGame) {
            this.closeGame();
        }

 // Cancel pending timers: a queued launch must not open a game after navigation,
 // and the hide is done now, before the references below are nulled.
        if (this.pendingLaunchTimer) {
            clearTimeout(this.pendingLaunchTimer);
            this.pendingLaunchTimer = null;
        }
        this.cancelGameWatch();
        // The details modal goes with the page: drop its focus trap's listeners.
        if (this.releaseInfoFocus) {
            this.releaseInfoFocus();
            this.releaseInfoFocus = null;
        }
        if (this.infoHideTimer) {
            clearTimeout(this.infoHideTimer);
            this.infoHideTimer = null;
        }
        if (this.gameHideTimer) {
            clearTimeout(this.gameHideTimer);
            this.gameHideTimer = null;
            if (this.gameContainer) this.gameContainer.style.display = 'none';
            if (this.gameContent) this.gameContent.innerHTML = '';
        }

 // Cleanup all game instances
        this.gameInstances.forEach(game => {
            if (game && typeof game.cleanup === 'function') {
                game.cleanup();
            }
        });
        this.gameInstances.clear();
        
 // Cleanup resources
        this.resources.forEach(cleanup => cleanup());
        this.resources.clear();
        
 // Abort all event listeners
        this.abortController.abort();
        
 // Cleanup filters manager
        if (this.filtersManager && typeof this.filtersManager.cleanup === 'function') {
            this.filtersManager.cleanup();
        }
        
 // Reset references
        this.projectsSection = null;
        this.gameContainer = null;
        this.gameContent = null;
        this.projectCards = null;
        this.filtersManager = null;
        
        console.log('✅ ProjectsPageManager cleanup complete');
    }

    /*
     * Shared by both game launchers (PageManager's normal path and this class's
     * fallback), so they behave the same. Static: they hold no manager state.
     */

    /**
     * Report whether a game iframe really loaded. An iframe fires 'load' for error pages
     * too, so 'load' alone proved nothing. Same-origin frames (the live site: games are
     * mrcargon.github.io/game-*) are checked properly: a failed navigation leaves no
     * readable document, and a 404 page is caught by a HEAD request (connect-src 'self').
     * A cross-origin frame (local dev) cannot be read at all, so there 'load' is all we get.
     * Calls exactly one of onReady() / onFail(reason), and neither if the frame is gone
     * or the watch was cancelled. Returns cancel(): call it when the game closes, is
     * replaced or retried (Astra bundle 4, F05: the frame stays connected through the
     * 300 ms close animation, so a check failing then drew the error and took focus).
     * Returns null if there is nothing to watch.
     */
    static watchGameFrame(frame, url, onReady, onFail, timeoutMs = 20000) {
        if (!frame || typeof url !== 'string') return null;
        let settled = false;
        let timer = null;
        const aborter = typeof AbortController === 'function' ? new AbortController() : null;
        let onLoad = null;
        // Every way out (answer, timeout, cancel) also aborts the HEAD request: a
        // timeout used to leave it running (Astra N10). Aborting a settled fetch is a no-op.
        const stop = () => {
            settled = true;
            clearTimeout(timer);
            frame.removeEventListener('load', onLoad);
            if (aborter) aborter.abort();
        };
        const finish = (ok, reason) => {
            if (settled) return;
            stop();
            if (!frame.isConnected) return; // closed or replaced meanwhile
            if (ok) onReady(); else onFail(reason);
        };
        onLoad = () => {
            let target;
            try { target = new window.URL(url, window.location.href); } catch { finish(false, 'bad URL'); return; }
            if (target.origin !== window.location.origin) { finish(true); return; }
            let doc = null;
            try { doc = frame.contentDocument; } catch { doc = null; }
            if (!doc) { finish(false, 'error page'); return; }
            fetch(target.href, { method: 'HEAD', cache: 'no-store', signal: aborter ? aborter.signal : undefined })
                .then((r) => finish(r.ok, `HTTP ${r.status}`))
                .catch(() => finish(false, 'network error'));
        };
        timer = setTimeout(() => finish(false, 'timed out'), timeoutMs);
        frame.addEventListener('load', onLoad, { once: true });
        return () => {
            if (settled) return;
            stop();
        };
    }

    /** Replace a game frame with a friendly message, a Try again button and a new-tab link. */
    static renderGameLoadError(gameContent, url, retry) {
        if (!gameContent) return false;
        gameContent.innerHTML = `
            <div class="game-load-error" role="alert" style="display:flex;align-items:center;justify-content:center;height:100%;padding:2rem;text-align:center;color:#fff;background:#14181f;">
                <div style="max-width:420px;">
                    <h3 style="margin:0 0 .75rem 0;">This game didn't load</h3>
                    <p style="opacity:.85;margin:0 0 1.5rem 0;">It may be a network hiccup. Try again, or open the game in its own tab.</p>
                    <div style="display:flex;gap:.75rem;justify-content:center;flex-wrap:wrap;">
                        <button type="button" class="project-btn" data-game-retry>Try again</button>
                        <a class="project-btn secondary" href="${url}" target="_blank" rel="noopener noreferrer">Open in new tab</a>
                    </div>
                </div>
            </div>`;
        const btn = gameContent.querySelector('[data-game-retry]');
        if (btn && typeof retry === 'function') btn.addEventListener('click', retry);
        if (btn) btn.focus();
        return true;
    }

    /**
     * Keep keyboard focus inside an open modal: Tab and Shift+Tab wrap, and focus that
     * escapes (e.g. tabbing out of the game iframe, whose keys we never see) is pulled
     * back. Focuses the modal's first control. Only controls that can really take focus
     * count (shown, visible, enabled, not tabindex -1, not inert); with none, focus goes
     * to the dialog itself (tabindex -1) instead of Tab doing nothing (Astra bundle 4,
     * A02). Returns release(): removes the trap and puts focus back on the first of
     * `returnTargets` that really takes it (the button that opened the modal, then
     * fallbacks for when that button has gone or is disabled; A01).
     */
    static trapFocus(container, returnTargets = []) {
        if (!container) return () => {};
        const { onTop, pop } = ProjectsPageManager._stackTrap();
        const SELECTOR = 'a[href], button, iframe, input, select, textarea, [tabindex]';
        const usable = (el) => {
            if (!el || !el.isConnected || el.getClientRects().length === 0) return false;
            if (el.disabled || el.tabIndex < 0 || (el.closest && el.closest('[inert]'))) return false;
            return window.getComputedStyle(el).visibility === 'visible';
        };
        const focusables = () => Array.from(container.querySelectorAll(SELECTOR)).filter(usable);
        if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
        const focusTo = (el) => {
            try { el.focus(); } catch { return false; }
            return document.activeElement === el;
        };
        // First usable control, else the dialog itself.
        const focusStart = (list = focusables()) => {
            if (list.length && focusTo(list[0])) return true;
            return focusTo(container);
        };
        const onKey = (e) => {
            if (e.key !== 'Tab' || !onTop()) return;
            const list = focusables();
            const active = document.activeElement;
            if (list.length === 0) { e.preventDefault(); focusTo(container); return; }
            const first = list[0];
            const last = list[list.length - 1];
            if (!container.contains(active) || active === container) { e.preventDefault(); focusStart(list); }
            else if (e.shiftKey && active === first) { e.preventDefault(); if (!focusTo(last)) focusTo(container); }
            else if (!e.shiftKey && active === last) { e.preventDefault(); if (!focusTo(first)) focusTo(container); }
        };
        const onFocusIn = (e) => { if (onTop() && !container.contains(e.target)) focusStart(); };
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('focusin', onFocusIn, true);
        // The modal's controls may still be visibility:hidden for a moment while its
        // open transition starts; so try now and then a few more times (bounded,
        // ~0.6 s) until a control inside has focus (the dialog itself is the fallback).
        let released = false;
        const onControl = () => container.contains(document.activeElement) && document.activeElement !== container;
        focusStart();
        let tries = 0;
        const startTimer = setInterval(() => {
            if (released || ++tries > 10 || onControl() || !onTop()) clearInterval(startTimer);
            else focusStart();
        }, 60);
        return () => {
            if (released) return;
            released = true;
            clearInterval(startTimer);
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('focusin', onFocusIn, true);
            if (!pop()) return; // a modal still open above this one keeps focus
            for (const el of returnTargets) {
                if (container.contains(el) || !usable(el) || typeof el.focus !== 'function') continue;
                if (focusTo(el)) return;
            }
            // Last resort, e.g. the card itself (a div, not tabbable): any target that takes focus.
            for (const el of returnTargets) {
                if (el && el.isConnected && !container.contains(el) && focusTo(el)) return;
            }
        };
    }

    /**
     * Key presses inside a game frame never reach the page, so Escape stopped closing
     * the game once the visitor clicked into it. On the live site the games share this
     * origin, so listen inside the frame too, from each load of its document. A
     * cross-origin frame throws on access and relies on the visible Close button.
     * Shared by both launchers (Astra A04). Returns unbind(), called on close/retry.
     */
    static bindFrameEscape(frame, onEscape) {
        if (!frame || typeof onEscape !== 'function') return () => {};
        let doc = null;
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            onEscape(e);
        };
        const attach = () => {
            if (doc) doc.removeEventListener('keydown', onKey);
            doc = null;
            try {
                doc = frame.contentWindow.document;
                doc.addEventListener('keydown', onKey);
            } catch {
                doc = null; // cross-origin: no access, by design
            }
        };
        frame.addEventListener('load', attach);
        return () => {
            frame.removeEventListener('load', attach);
            if (doc) { try { doc.removeEventListener('keydown', onKey); } catch { /* frame gone */ } }
            doc = null;
        };
    }

    /**
     * Focus traps stack (the details modal, then the game its Play button opens): only
     * the newest acts, so two traps never pull focus back and forth. pop() removes this
     * trap and says whether it was the newest (only then may it move focus back).
     */
    static _stackTrap() {
        const stack = ProjectsPageManager._focusTraps || (ProjectsPageManager._focusTraps = []);
        const token = {};
        stack.push(token);
        const onTop = () => stack[stack.length - 1] === token;
        const pop = () => {
            const top = onTop();
            const i = stack.indexOf(token);
            if (i !== -1) stack.splice(i, 1);
            return top;
        };
        return { onTop, pop };
    }

    /** Where focus goes when a game closes: the opener, else that game's card buttons. */
    static gameReturnTargets(opener, gameType) {
        const card = document.querySelector(`.project-card [data-game="${gameType}"]`)?.closest('.project-card');
        return [opener, card?.querySelector('[data-game]'), card?.querySelector('.view-details-btn'), card].filter(Boolean);
    }
}

// Export for module systems
// Browser-only export
if (typeof window !== 'undefined') {
    window.ProjectsPageManager = ProjectsPageManager;
}
