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

 // All games are external multi-repo spokes - build the iframe frame
            this.launchExternalGame(gameType);

 // Setup controls
            this.setupGameControls();

            console.log(`✅ ${gameType} game launched successfully`);
            
        } catch (error) {
            console.error(`❌ Failed to launch ${gameType}:`, error);
            this.showGameError(error.message);
            
 // Reset state on error
            this.activeGame = null;
        } finally {
 // Reset button after delay
            setTimeout(() => this.setButtonLoading(button, false), 1000);
        }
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
            
            this.showProjectInfo(projectId);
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
    showProjectInfo(projectId) {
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
        
        // Show modal with CSS class system
        this.projectInfoModal.style.display = 'flex';
        this.projectInfoModal.classList.add('active');
        
        // Disable body scroll
        document.body.classList.add('project-modal-open');
        document.body.style.overflow = 'hidden';
        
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
        
        // Re-enable body scroll
        document.body.classList.remove('project-modal-open');
        document.body.style.overflow = '';
        
        // Wait for animation before hiding
        setTimeout(() => {
            this.projectInfoModal.style.display = 'none';
            if (this.projectInfoContent) {
                this.projectInfoContent.innerHTML = '';
            }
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
        const actionButtons = this.generateActionButtons(hasGame, gameType);
        
        // Generate modal HTML
        const modalHTML = `
            <div class="modal-project-details">
                <div class="modal-project-image">
                    <img src="${image}" alt="${title}">
                </div>
                <div class="modal-project-info">
                    <h2 class="modal-project-title">${title}</h2>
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
    generateActionButtons(hasGame, gameType) {
        // GOLDEN RULE 5: Parameter validation
        if (!this.c_assert(typeof hasGame === 'boolean')) {
            console.warn('⚠️ Invalid hasGame parameter');
            hasGame = false;
        }
        
        if (hasGame && gameType) {
            return `
                <button class="modal-action-btn" data-modal-game="${gameType}" data-action="play-game">
                    <span>🎮</span> Play Game
                </button>
                <button class="modal-action-btn secondary" data-action="view-code" data-project="${gameType}">
                    <span>🔗</span> View Code
                </button>
            `;
        } else {
            return `
                <button class="modal-action-btn" data-action="live-demo" data-project="demo">
                    <span>🌐</span> Live Demo
                </button>
                <button class="modal-action-btn secondary" data-action="view-code" data-project="demo">
                    <span>🔗</span> View Code
                </button>
            `;
        }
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
            case 'view-code':
                this.handleViewCodeAction(project, button);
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
        
        // Define demo URLs for different projects
        const demoUrls = {
            'barista-game': '#', // Game launches in modal, no separate demo
            'portfolio-site': window.location.origin, // Current portfolio site
            'solar-system': '#', // Solar system is part of main page
            'unknown-underworld': '#' // private repo while in development, no public demo
        };
        
        const demoUrl = demoUrls[project];
        
        setTimeout(() => {
            this.setButtonLoading(button, false);
            
            if (demoUrl && demoUrl !== '#') {
                // Open live demo in new window
                window.open(demoUrl, '_blank', 'noopener,noreferrer');
                this.showUserFeedback('Live demo opened in new tab', 'success');
            } else {
                // For projects without separate demos, show appropriate message
                if (project === 'barista-game') {
                    this.showUserFeedback('Use "Play Game" button to try the interactive game', 'info');
                } else if (project === 'portfolio-site') {
                    this.showUserFeedback('You are currently viewing the live demo!', 'info');
                } else {
                    this.showUserFeedback('Demo not available - check the code repository', 'info');
                }
            }
        }, 800);
        
        console.log('🌐 Live demo action triggered:', project);
    }
    
    /**
     * Handle view code action - Golden Rules compliant
     */
    handleViewCodeAction(project, button) {
        // GOLDEN RULE 5: Assertions for validation
        if (!this.c_assert(typeof project === 'string')) {
            this.setButtonLoading(button, false);
            this.showUserFeedback('Code repository not available', 'error');
            return;
        }
        
        // Define GitHub repository URLs for different projects
        const repoUrls = {
            'barista-game': 'https://github.com/MrCargon/game-barista',
            'portfolio-site': 'https://github.com/MrCargon/MrCargon.github.io',
            'solar-system': 'https://github.com/MrCargon/MrCargon.github.io/tree/main/src/components/simulation',
            'unknown-underworld': 'https://github.com/MrCargon/MrCargon.github.io' // game repo is private; falls back to this site
        };
        
        const repoUrl = repoUrls[project] || 'https://github.com/MrCargon/MrCargon.github.io';
        
        setTimeout(() => {
            this.setButtonLoading(button, false);
            
            // Open GitHub repository in new window
            window.open(repoUrl, '_blank', 'noopener,noreferrer');
            this.showUserFeedback('GitHub repository opened in new tab', 'success');
        }, 600);
        
        console.log('🔗 View code action triggered:', project, 'URL:', repoUrl);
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
}

// Export for module systems
// Browser-only export
if (typeof window !== 'undefined') {
    window.ProjectsPageManager = ProjectsPageManager;
}
